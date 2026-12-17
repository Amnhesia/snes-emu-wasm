#!/usr/bin/env python3
"""Writes tiny test ROMs of our own for the NES, Game Boy, Game Boy Advance and
Mega Drive cores. Each one shows a single colour that changes while any button
of pad 1 (or pad 2) is held, and keeps a counter plus the pad bits in RAM, so
the RAM checksum used by online play depends on the input of both players.
  NES: red, green while pressed       GB: white, black while pressed
  GBA: red, green while pressed       MD: red, green while pressed
Usage: python3 make_test_roms.py <output dir>"""
import os, struct, sys

def nes():
    code, labels, fix = bytearray(), {}, []
    def b(*xs): code.extend(xs)
    def L(name): labels[name] = len(code)
    def br(op, name): b(op, 0); fix.append((len(code) - 1, name))
    L('reset'); b(0x78, 0xD8, 0xA2, 0xFF, 0x9A)            # sei; cld; ldx #$ff; txs
    L('v1'); b(0x2C, 0x02, 0x20); br(0x10, 'v1')            # bit $2002; bpl
    L('v2'); b(0x2C, 0x02, 0x20); br(0x10, 'v2')
    b(0xA9, 0x00, 0x8D, 0x00, 0x20)                         # lda #0; sta $2000
    b(0xA9, 0x0A, 0x8D, 0x01, 0x20)                         # lda #$0a; sta $2001 (background on)
    L('loop')
    L('w'); b(0x2C, 0x02, 0x20); br(0x10, 'w')              # wait for vblank
    b(0xA9, 0x01, 0x8D, 0x16, 0x40, 0xA9, 0x00, 0x8D, 0x16, 0x40)  # strobe pads
    b(0x85, 0x03, 0xA2, 0x08)                               # sta $03 (=0); ldx #8
    L('rd')
    b(0xAD, 0x16, 0x40, 0x29, 0x01, 0x05, 0x03, 0x85, 0x03) # lda $4016; and #1; ora $03; sta $03
    b(0xAD, 0x17, 0x40, 0x29, 0x01, 0x05, 0x03, 0x85, 0x03) # same for $4017
    b(0xCA); br(0xD0, 'rd')                                 # dex; bne rd
    b(0xA0, 0x16, 0xA5, 0x03); br(0xF0, 'set')              # ldy #$16 (red); lda $03; beq set
    b(0xA0, 0x2A)                                           # ldy #$2a (green)
    L('set')
    b(0xA9, 0x3F, 0x8D, 0x06, 0x20, 0xA9, 0x00, 0x8D, 0x06, 0x20, 0x8C, 0x07, 0x20)  # $3f00 <- y
    b(0xA9, 0x00, 0x8D, 0x06, 0x20, 0x8D, 0x06, 0x20, 0x8D, 0x05, 0x20, 0x8D, 0x05, 0x20)
    b(0xE6, 0x00, 0xA5, 0x01, 0x18, 0x65, 0x03, 0x85, 0x01) # inc $00; $01 += $03
    b(0x4C, *struct.pack('<H', 0x8000 + labels['loop']))     # jmp loop
    for at, name in fix:
        off = labels[name] - (at + 1)
        assert -128 <= off < 128
        code[at] = off & 0xFF
    prg = bytearray(0x4000); prg[:len(code)] = code
    prg[0x3FFA:0x4000] = struct.pack('<HHH', 0x8000, 0x8000, 0x8000)
    return b'NES\x1a\x01\x01' + bytes(10) + bytes(prg) + bytes(0x2000)

def gb():
    rom = bytearray(0x8000)
    rom[0x100:0x104] = bytes([0x00, 0xC3, 0x50, 0x01])      # nop; jp $0150
    rom[0x134:0x13E] = b'TESTROM\0\0\0'
    code = bytes.fromhex(
        'F3 31FEFF'                     # di; ld sp,$fffe
        '3E20 E000 F000 F000 E60F 47'   # read the d-pad nibble -> b
        '3E10 E000 F000 F000 E60F A0 4F'  # read the buttons nibble, and b -> c
        '3E30 E000'                     # deselect
        '2100C0 34 2C 79 86 77'         # inc ($c000); ($c001) += c
        '79 FE0F 3E00 2802 3EFF E047'   # bgp = $00 at rest, $ff while pressed
        '18D0')                         # jr loop
    rom[0x150:0x150 + len(code)] = code
    x = 0
    for i in range(0x134, 0x14D): x = (x - rom[i] - 1) & 0xFF
    rom[0x14D] = x
    return bytes(rom)

def gba():
    # ARM code assembled from: DISPCNT=0 (backdrop only); loop: read KEYINPUT,
    # palette[0] = green if any key is down else red; EWRAM counter += 1 + keys
    rom = bytearray(0x10000)
    rom[0:4] = bytes.fromhex('2e0000ea')                      # b 0xc0
    rom[0xA0:0xAC] = b'TESTROM\0\0\0\0\0'
    rom[0xB2] = 0x96
    c = 0
    for i in range(0xA0, 0xBD): c = (c - rom[i]) & 0xFF
    rom[0xBD] = (c - 0x19) & 0xFF
    code = bytes.fromhex('0103a0e30010a0e3b010c0e10524a0e31f40a0e33e5ea0e30264a0e3137e80e2'
                         '24809fe5b030d7e10330e0e1083013e0b050c211b040c201009096e5019089e2'
                         '039089e0009086e5f5ffffeaff030000')
    rom[0xC0:0xC0 + len(code)] = code
    return bytes(rom)

def md():
    # 68000 code: display on, backdrop = colour 0; loop: read both pads,
    # colour 0 = green if any of up/down/left/right/B/C is down else red;
    # RAM counter += 1 and RAM byte += pad bits
    rom = bytearray(0x20000)
    rom[0:8] = struct.pack('>II', 0x00FFFE00, 0x200)
    for v in range(8, 0x100, 4): rom[v:v + 4] = struct.pack('>I', 0x200)
    rom[0x100:0x110] = b'SEGA MEGA DRIVE '
    rom[0x150:0x160] = b'TEST ROM        '
    rom[0x1A0:0x1A8] = struct.pack('>II', 0, len(rom) - 1)
    rom[0x1A8:0x1B0] = struct.pack('>II', 0xFF0000, 0xFFFFFF)
    rom[0x1F0:0x1F3] = b'JUE'
    code = bytes.fromhex(
        '46fc2700'                                            # move #$2700,sr
        '41f900c0000443f900c0000045f900a1000347f900a10005'
        '49f900ff00004bf900ff00044df900a10009'
        '30bc800430bc814430bc87001cbc00404df900a1000b1cbc0040'
        '14bc0040101216bc00401213c001c03c003f20bcc00000000c00003f'
        '670632bc00e0600432bc000e2614d6bc0000000128831815d8001a8460c6')
    rom[0x200:0x200 + len(code)] = code
    return bytes(rom)

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(out, exist_ok=True)
    for name, data in (('test.nes', nes()), ('test.gb', gb()), ('test.gba', gba()), ('test.md', md())):
        with open(os.path.join(out, name), 'wb') as f: f.write(data)
        print(name, len(data))
