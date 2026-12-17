/* Minimal libretro frontend for the browser.
 * Links against the snes9x libretro core (built with Emscripten) and exposes
 * a tiny C API that web/app.js drives: load a ROM from memory, run one frame,
 * read the RGBA frame and the audio samples, set the pad buttons, and
 * save/load states and battery RAM. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <stdint.h>
#include <emscripten/emscripten.h>
#include "libretro.h"

#define MAX_W 1024
#define MAX_H 512
#define AUDIO_CAP (8192 * 2)

static uint32_t video_rgba[MAX_W * MAX_H];
static int video_w = 256, video_h = 224;
static int pixfmt = RETRO_PIXEL_FORMAT_RGB565;

static int16_t audio_buf[AUDIO_CAP];
static int audio_frames = 0; /* stereo frames in audio_buf */

static uint16_t pad_state[8];
static struct retro_system_av_info av;
static int loaded = 0;
static const char *dir_path = "/tmp";

static void log_cb(enum retro_log_level level, const char *fmt, ...)
{
    va_list ap;
    if (level < RETRO_LOG_WARN) return;
    va_start(ap, fmt);
    vfprintf(stderr, fmt, ap);
    va_end(ap);
}

static bool env_cb(unsigned cmd, void *data)
{
    switch (cmd & 0xffff) {
    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE:
        ((struct retro_log_callback *)data)->log = log_cb;
        return true;
    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
    case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
        *(const char **)data = dir_path;
        return true;
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: {
        int f = *(const enum retro_pixel_format *)data;
        if (f == RETRO_PIXEL_FORMAT_RGB565 || f == RETRO_PIXEL_FORMAT_XRGB8888) {
            pixfmt = f;
            return true;
        }
        return false;
    }
    case RETRO_ENVIRONMENT_GET_INPUT_BITMASKS:
        return true;
    case RETRO_ENVIRONMENT_GET_CAN_DUPE:
        if (data) *(bool *)data = true;
        return true;
    case RETRO_ENVIRONMENT_GET_AUDIO_VIDEO_ENABLE:
        if (data) *(int *)data = 3;
        return true;
    case RETRO_ENVIRONMENT_GET_VARIABLE:
    case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE:
        if (cmd == RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE && data) *(bool *)data = false;
        return false;
    case RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO:
        av = *(const struct retro_system_av_info *)data;
        return true;
    case RETRO_ENVIRONMENT_SET_GEOMETRY:
        av.geometry = *(const struct retro_game_geometry *)data;
        return true;
    case RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS:
    case RETRO_ENVIRONMENT_SET_CONTROLLER_INFO:
    case RETRO_ENVIRONMENT_SET_PERFORMANCE_LEVEL:
    case RETRO_ENVIRONMENT_SET_SUPPORT_ACHIEVEMENTS:
    case RETRO_ENVIRONMENT_SET_SUBSYSTEM_INFO:
    case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_DISPLAY:
        return true;
    default:
        return false;
    }
}

static void video_cb(const void *data, unsigned w, unsigned h, size_t pitch)
{
    unsigned x, y;
    if (!data) return; /* duplicate frame: keep the last one */
    if (w > MAX_W) w = MAX_W;
    if (h > MAX_H) h = MAX_H;
    video_w = (int)w;
    video_h = (int)h;
    if (pixfmt == RETRO_PIXEL_FORMAT_RGB565) {
        for (y = 0; y < h; y++) {
            const uint16_t *src = (const uint16_t *)((const uint8_t *)data + y * pitch);
            uint32_t *dst = video_rgba + y * w;
            for (x = 0; x < w; x++) {
                uint16_t p = src[x];
                uint32_t r = (p >> 11) & 0x1f, g = (p >> 5) & 0x3f, b = p & 0x1f;
                r = (r << 3) | (r >> 2);
                g = (g << 2) | (g >> 4);
                b = (b << 3) | (b >> 2);
                dst[x] = 0xff000000u | (b << 16) | (g << 8) | r;
            }
        }
    } else {
        for (y = 0; y < h; y++) {
            const uint32_t *src = (const uint32_t *)((const uint8_t *)data + y * pitch);
            uint32_t *dst = video_rgba + y * w;
            for (x = 0; x < w; x++) {
                uint32_t p = src[x];
                dst[x] = 0xff000000u | ((p & 0xff) << 16) | (p & 0xff00) | ((p >> 16) & 0xff);
            }
        }
    }
}

static size_t audio_batch_cb(const int16_t *data, size_t frames)
{
    size_t room = AUDIO_CAP / 2 - audio_frames;
    if (frames > room) frames = room;
    memcpy(audio_buf + audio_frames * 2, data, frames * 4);
    audio_frames += (int)frames;
    return frames;
}

static void audio_cb(int16_t l, int16_t r)
{
    int16_t s[2];
    s[0] = l; s[1] = r;
    audio_batch_cb(s, 1);
}

static void input_poll_cb(void) {}

static int16_t input_state_cb(unsigned port, unsigned device, unsigned index, unsigned id)
{
    if (port >= 8 || (device & 0xff) != RETRO_DEVICE_JOYPAD) return 0;
    if (id == RETRO_DEVICE_ID_JOYPAD_MASK) return (int16_t)pad_state[port];
    if (id < 16) return (pad_state[port] >> id) & 1;
    return 0;
}

EMSCRIPTEN_KEEPALIVE int emu_init(void)
{
    retro_set_environment(env_cb);
    retro_set_video_refresh(video_cb);
    retro_set_audio_sample(audio_cb);
    retro_set_audio_sample_batch(audio_batch_cb);
    retro_set_input_poll(input_poll_cb);
    retro_set_input_state(input_state_cb);
    retro_init();
    return 1;
}

/* name: the file name (its extension tells some cores which system it is).
   Cores that only read games from disk get a copy in the in-memory /tmp. */
EMSCRIPTEN_KEEPALIVE int emu_load(const void *rom, int size, const char *name)
{
    struct retro_game_info info;
    struct retro_system_info sys;
    static char path[300];
    if (loaded) { retro_unload_game(); loaded = 0; }
    memset(&info, 0, sizeof(info));
    memset(&sys, 0, sizeof(sys));
    retro_get_system_info(&sys);
    snprintf(path, sizeof(path), "/tmp/%s", (name && *name && !strchr(name, '/')) ? name : "game.sfc");
    if (sys.need_fullpath) {
        FILE *f = fopen(path, "wb");
        if (!f) return 0;
        if (fwrite(rom, 1, (size_t)size, f) != (size_t)size) { fclose(f); return 0; }
        fclose(f);
    }
    info.path = path;
    info.data = rom;
    info.size = (size_t)size;
    if (!retro_load_game(&info)) return 0;
    retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
    retro_set_controller_port_device(1, RETRO_DEVICE_JOYPAD);
    retro_get_system_av_info(&av);
    audio_frames = 0;
    loaded = 1;
    return 1;
}

EMSCRIPTEN_KEEPALIVE void emu_run(void) { if (loaded) retro_run(); }
EMSCRIPTEN_KEEPALIVE void emu_reset(void) { if (loaded) retro_reset(); }
EMSCRIPTEN_KEEPALIVE void emu_set_pad(int port, int mask) { if (port >= 0 && port < 8) pad_state[port] = (uint16_t)mask; }

EMSCRIPTEN_KEEPALIVE uint32_t *emu_video_ptr(void) { return video_rgba; }
EMSCRIPTEN_KEEPALIVE int emu_video_w(void) { return video_w; }
EMSCRIPTEN_KEEPALIVE int emu_video_h(void) { return video_h; }

EMSCRIPTEN_KEEPALIVE int16_t *emu_audio_ptr(void) { return audio_buf; }
EMSCRIPTEN_KEEPALIVE int emu_audio_frames(void) { return audio_frames; }
EMSCRIPTEN_KEEPALIVE void emu_audio_clear(void) { audio_frames = 0; }

EMSCRIPTEN_KEEPALIVE double emu_fps(void) { return av.timing.fps; }
EMSCRIPTEN_KEEPALIVE double emu_sample_rate(void) { return av.timing.sample_rate; }
EMSCRIPTEN_KEEPALIVE double emu_aspect(void) { return av.geometry.aspect_ratio; }

EMSCRIPTEN_KEEPALIVE int emu_state_size(void) { return loaded ? (int)retro_serialize_size() : 0; }
EMSCRIPTEN_KEEPALIVE int emu_state_save(void *buf, int size) { return loaded && retro_serialize(buf, (size_t)size) ? 1 : 0; }
EMSCRIPTEN_KEEPALIVE int emu_state_load(const void *buf, int size) { return loaded && retro_unserialize(buf, (size_t)size) ? 1 : 0; }

EMSCRIPTEN_KEEPALIVE void *emu_sram_ptr(void) { return loaded ? retro_get_memory_data(RETRO_MEMORY_SAVE_RAM) : NULL; }
EMSCRIPTEN_KEEPALIVE int emu_sram_size(void) { return loaded ? (int)retro_get_memory_size(RETRO_MEMORY_SAVE_RAM) : 0; }

/* FNV-1a over work RAM: compared between netplay peers to spot a desync. */
EMSCRIPTEN_KEEPALIVE uint32_t emu_ram_hash(void)
{
    const uint8_t *p;
    size_t n, i;
    uint32_t h = 2166136261u;
    if (!loaded) return 0;
    p = (const uint8_t *)retro_get_memory_data(RETRO_MEMORY_SYSTEM_RAM);
    n = retro_get_memory_size(RETRO_MEMORY_SYSTEM_RAM);
    if (!p) return 0;
    for (i = 0; i < n; i++) { h ^= p[i]; h *= 16777619u; }
    return h;
}
