"""Writes a tiny SNES test ROM (our own code, free to use) for checking the
emulator: the screen is red, and turns green while any button on pad 1 or 2
is held. Work RAM $00-$02 count and sum the presses of both pads, so two
netplay peers fed different inputs end up with different RAM.
Usage: python3 make_test_rom.py out.sfc"""
import sys

code = bytearray()
labels, fixups = {}, []

def emit(*b): code.extend(b)
def label(n): labels[n] = len(code)
def br(op, n): emit(op, 0); fixups.append((len(code) - 1, n))
def sta(addr): emit(0x8D, addr & 0xFF, addr >> 8)
def stz(addr): emit(0x9C, addr & 0xFF, addr >> 8)
def lda_i(v): emit(0xA9, v)
def lda(addr): emit(0xAD, addr & 0xFF, addr >> 8)

emit(0x78, 0x18, 0xFB, 0xE2, 0x30)      # sei; clc; xce; sep #$30
lda_i(0x80); sta(0x2100)                 # forced blank
stz(0x4200)
stz(0x2121); lda_i(0x1F); sta(0x2122); stz(0x2122)   # colour 0 = red
lda_i(0x0F); sta(0x2100)                 # screen on
lda_i(0x01); sta(0x4200)                 # auto joypad read
label('vb'); lda(0x4212); br(0x10, 'vb')            # wait for vblank
label('ar'); lda(0x4212); emit(0x29, 0x01); br(0xD0, 'ar')  # joypad read done
lda(0x4219); emit(0x0D, 0x18, 0x42)                         # pad 1
emit(0x0D, 0x1A, 0x42); emit(0x0D, 0x1B, 0x42); br(0xF0, 'red')  # | pad 2
emit(0xE6, 0x00)                                             # inc $00
emit(0x18); lda(0x421B); emit(0x65, 0x01, 0x85, 0x01)        # $01 += pad 2 high
emit(0x18); lda(0x4219); emit(0x65, 0x02, 0x85, 0x02)        # $02 += pad 1 high
stz(0x2121); lda_i(0xE0); sta(0x2122); lda_i(0x03); sta(0x2122)  # green
br(0x80, 'novb')
label('red'); stz(0x2121); lda_i(0x1F); sta(0x2122); stz(0x2122)
label('novb'); lda(0x4212); br(0x30, 'novb')       # wait for vblank to end
br(0x80, 'vb')
label('nmi'); emit(0x40)                             # rti

for pos, n in fixups:
    d = labels[n] - (pos + 1)
    assert -128 <= d < 128
    code[pos] = d & 0xFF

rom = bytearray(b'\xff' * 0x20000)
rom[0:len(code)] = code
h = 0x7FC0
rom[h:h + 21] = b'EMU TEST ROM'.ljust(21)
rom[h + 21] = 0x20   # LoROM
rom[h + 22] = 0x00   # ROM only
rom[h + 23] = 0x07   # 128 KB
rom[h + 24] = 0x00   # no SRAM
rom[h + 25] = 0x01   # North America (NTSC)
rom[h + 26] = 0x00
rom[h + 27] = 0x00
nmi = 0x8000 + labels['nmi']
for v in (0x7FEA, 0x7FFA):              # NMI vectors (native, emulation)
    rom[v], rom[v + 1] = nmi & 0xFF, nmi >> 8
rom[0x7FFC], rom[0x7FFD] = 0x00, 0x80   # RESET -> $8000
rom[0x7FDC:0x7FE0] = b'\xff\xff\x00\x00'
s = sum(rom) & 0xFFFF
rom[0x7FDC], rom[0x7FDD] = (s ^ 0xFFFF) & 0xFF, (s ^ 0xFFFF) >> 8
rom[0x7FDE], rom[0x7FDF] = s & 0xFF, s >> 8
open(sys.argv[1], 'wb').write(rom)
print('wrote', sys.argv[1], len(rom), 'bytes')
