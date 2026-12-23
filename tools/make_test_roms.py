#!/usr/bin/env python3
"""Writes tiny test ROMs of our own for the NES, Game Boy, Game Boy Advance,
Mega Drive, PC Engine, Atari 2600, Atari 7800, WonderSwan, Neo Geo Pocket and
Virtual Boy cores. Each one shows a single colour that changes while any button
of pad 1 (or pad 2) is held, and keeps a counter plus the pad bits in RAM, so
the RAM checksum used by online play depends on the input of both players.
  NES: red, green while pressed       GB: white, black while pressed
  GBA: red, green while pressed       MD: red, green while pressed
  PCE: red, green while pressed       2600 and 7800: red, green while pressed
  WonderSwan: white, black while pressed
  Neo Geo Pocket and Virtual Boy: only a loop that keeps the CPU busy (no
  assembler for their CPUs here), used to check that the core boots and runs.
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

class Asm6502:
    """Just enough of a 6502 assembler: raw bytes, labels and branches."""
    def __init__(self, org):
        self.org, self.code, self.labels, self.fix = org, bytearray(), {}, []
    def b(self, *xs): self.code.extend(xs)
    def L(self, name): self.labels[name] = len(self.code)
    def br(self, op, name): self.b(op, 0); self.fix.append(('rel', len(self.code) - 1, name))
    def jmp(self, name): self.b(0x4C, 0, 0); self.fix.append(('abs', len(self.code) - 2, name))
    def done(self):
        for kind, at, name in self.fix:
            if kind == 'rel':
                off = self.labels[name] - (at + 1)
                assert -128 <= off < 128
                self.code[at] = off & 0xFF
            else:
                self.code[at:at + 2] = struct.pack('<H', self.org + self.labels[name])
        return bytes(self.code)

def a26():
    a = Asm6502(0xF000)
    a.L('reset'); a.b(0x78, 0xD8, 0xA2, 0xFF, 0x9A, 0xA9, 0x00)   # sei; cld; ldx #$ff; txs; lda #0
    a.L('clr'); a.b(0x95, 0x00, 0xCA); a.br(0xD0, 'clr')           # clear TIA and RAM
    a.L('frame')
    a.b(0xA9, 0x02, 0x85, 0x00, 0x85, 0x02, 0x85, 0x02, 0x85, 0x02, 0xA9, 0x00, 0x85, 0x00)  # vsync
    a.b(0xAD, 0x80, 0x02, 0x49, 0xFF, 0x85, 0x82)                  # $82 = ~SWCHA (directions)
    a.b(0xA5, 0x0C, 0x25, 0x0D, 0x30, 0x06, 0xA9, 0x01, 0x05, 0x82, 0x85, 0x82)  # fire -> bit 0 (bmi skips)
    a.b(0xE6, 0x80, 0xA5, 0x81, 0x18, 0x65, 0x82, 0x85, 0x81)      # inc $80; $81 += $82
    a.b(0xA2, 0x44, 0xA5, 0x82); a.br(0xF0, 'col'); a.b(0xA2, 0xC6)  # red, or green if pressed
    a.L('col'); a.b(0x86, 0x09)                                    # stx COLUBK
    a.b(0xA0, 0xFF); a.L('l1'); a.b(0x85, 0x02, 0x88); a.br(0xD0, 'l1')   # 255 lines
    a.b(0xA0, 0x04); a.L('l2'); a.b(0x85, 0x02, 0x88); a.br(0xD0, 'l2')   # + 4 + 3 = 262
    a.jmp('frame')
    rom = bytearray(0x1000); code = a.done(); rom[:len(code)] = code
    rom[0xFFC:0x1000] = struct.pack('<HH', 0xF000, 0xF000)
    return bytes(rom)

def a78():
    a = Asm6502(0x8000)
    a.b(0x78, 0xD8, 0xA2, 0xFF, 0x9A)                              # sei; cld; ldx #$ff; txs
    a.b(0xA9, 0x07, 0x85, 0x01)                                    # INPTCTRL: lock in 7800 mode
    a.b(0xA9, 0x60, 0x85, 0x3C)                                    # CTRL: DMA off (backdrop only)
    a.L('loop')
    a.L('w1'); a.b(0x24, 0x28); a.br(0x30, 'w1')                   # wait for the end of vblank
    a.L('w2'); a.b(0x24, 0x28); a.br(0x10, 'w2')                   # then for the next vblank
    a.b(0xAD, 0x80, 0x02, 0x49, 0xFF, 0x85, 0x40)                  # $40 = ~SWCHA
    a.b(0xE6, 0x41, 0xA5, 0x42, 0x18, 0x65, 0x40, 0x85, 0x42)
    a.b(0xA2, 0x44, 0xA5, 0x40); a.br(0xF0, 'col'); a.b(0xA2, 0xC6)
    a.L('col'); a.b(0x86, 0x20)                                    # BACKGRND
    a.jmp('loop')
    rom = bytearray(0x8000); code = a.done(); rom[:len(code)] = code
    rom[0x7FF8] = 0xFF; rom[0x7FF9] = 0x87                         # no encryption check; ROM from $8000
    rom[0x7FFA:0x8000] = struct.pack('<HHH', 0x8000, 0x8000, 0x8000)
    hdr = bytearray(128)
    hdr[0] = 1; hdr[1:10] = b'ATARI7800'; hdr[17:25] = b'TESTROM '
    hdr[49:53] = struct.pack('>I', len(rom)); hdr[55] = 1; hdr[56] = 1
    hdr[100:128] = b'ACTUAL CART DATA STARTS HERE'
    return bytes(hdr) + bytes(rom)

def pce():
    a = Asm6502(0xE000)
    a.b(0x78, 0xD4, 0xD8, 0xA2, 0xFF, 0x9A)                        # sei; csh; cld; ldx #$ff; txs
    a.b(0xA9, 0xFF, 0x53, 0x01, 0xA9, 0xF8, 0x53, 0x02)            # MPR0 = I/O, MPR1 = RAM ($2000)
    a.b(0x03, 0x05, 0x13, 0x00, 0x23, 0x00)                        # VDC control = 0: backdrop only
    a.L('loop')
    a.b(0xA9, 0x01, 0x8D, 0x00, 0x10, 0xA9, 0x03, 0x8D, 0x00, 0x10, 0xA9, 0x01, 0x8D, 0x00, 0x10)
    a.b(0xEA, 0xEA, 0xEA, 0xAD, 0x00, 0x10, 0x29, 0x0F, 0x49, 0x0F, 0x85, 0x00)    # directions
    a.b(0xA9, 0x00, 0x8D, 0x00, 0x10, 0xEA, 0xEA, 0xEA, 0xAD, 0x00, 0x10, 0x29, 0x0F, 0x49, 0x0F, 0x05, 0x00, 0x85, 0x00)
    for sel in (0x01, 0x00):                                     # pad 2, through the multitap
        a.b(0xA9, sel, 0x8D, 0x00, 0x10, 0xEA, 0xEA, 0xEA, 0xAD, 0x00, 0x10, 0x29, 0x0F, 0x49, 0x0F, 0x05, 0x00, 0x85, 0x00)
    a.b(0xE6, 0x01, 0xA5, 0x02, 0x18, 0x65, 0x00, 0x85, 0x02)
    a.b(0xA2, 0x38, 0xA0, 0x00, 0xA5, 0x00); a.br(0xF0, 'col'); a.b(0xA2, 0xC0, 0xA0, 0x01)  # red / green
    a.L('col')
    for hi in (0x00, 0x01):                                       # colour 0 and colour $100
        a.b(0x9C, 0x02, 0x04, 0xA9, hi, 0x8D, 0x03, 0x04, 0x8E, 0x04, 0x04, 0x8C, 0x05, 0x04)
    a.jmp('loop')
    a.L('rti'); a.b(0x40)
    rom = bytearray(0x8000); code = a.done(); rom[:len(code)] = code
    r = 0xE000 + a.labels['rti']
    rom[0x1FF6:0x2000] = struct.pack('<HHHHH', r, r, r, r, 0xE000)
    return bytes(rom)

def ws():
    rom = bytearray(0x10000)
    code = bytes.fromhex('fa31c08ed88ed0bc0020b0f0e61c30c0e600e601b020e6b5909090e4b5240f88c3b040e6b5'
                         '909090e4b5240f08c3b010e6b5909090e4b5240f08c3fe060001001e010130c084db7402b001e620ebc5')
    rom[:len(code)] = code
    rom[0xFFF0:0xFFF5] = bytes([0xEA, 0x00, 0x00, 0x00, 0xF0])     # jmp far f000:0000
    rom[0xFFF6:0xFFFE] = bytes([0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x04, 0x00])
    rom[0xFFFE:0x10000] = struct.pack('<H', sum(rom[:0xFFFE]) & 0xFFFF)
    return bytes(rom)

def ngp():
    rom = bytearray(0x20000)
    rom[0:28] = b'COPYRIGHT BY SNK CORPORATION'
    rom[0x1C:0x20] = struct.pack('<I', 0x200040)
    rom[0x23] = 0x10; rom[0x24:0x30] = b'TESTROM     '
    rom[0x40:0x42] = bytes([0x68, 0xFE])                             # jr t,$
    return bytes(rom)

def vb():
    return bytes([0x00, 0x8A]) * 0x10000                             # every halfword: br $

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(out, exist_ok=True)
    for name, data in (('test.nes', nes()), ('test.gb', gb()), ('test.gba', gba()), ('test.md', md()), ('test.pce', pce()),
                       ('test.a26', a26()), ('test.a78', a78()), ('test.ws', ws()), ('test.ngp', ngp()), ('test.vb', vb())):
        with open(os.path.join(out, name), 'wb') as f: f.write(data)
        print(name, len(data))
