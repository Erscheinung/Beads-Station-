// Beads Station's own themes, in Ghostty format like the rest (see index.ts).
// Original palettes: every ANSI colour reaches 4.5:1 on its background and
// keeps its meaning (red reads red). themeContrast.test.ts holds them to that.

export interface SignatureTheme { id: string; mood: string; source: string }

export const SIGNATURE_THEMES: readonly SignatureTheme[] = [
  {
    id: 'relay-lime',
    mood: 'Military radar: phosphor green and electric lime',
    source: `
background = #0b0e09
foreground = #edf9df
cursor-color = #c0ff39
selection-background = #374a1c
selection-foreground = #f4ffde
palette = 0=#191d14
palette = 1=#ff6056
palette = 2=#6cdd4d
palette = 3=#e4db37
palette = 4=#609aff
palette = 5=#e978df
palette = 6=#32d8d0
palette = 7=#cdd5bc
palette = 8=#89967c
palette = 9=#ff9385
palette = 10=#9aff69
palette = 11=#f8ff62
palette = 12=#98bfff
palette = 13=#ff9af7
palette = 14=#77fff2
palette = 15=#f8fff2
bs-accent = #c0ff39
bs-orange = #ff9835
bs-cmd-color = #80f7d7
`,
  },
  {
    id: 'bathyscope',
    mood: 'Deep-sea instruments and luminous turquoise',
    source: `
background = #03252b
foreground = #d6fffa
cursor-color = #41f3da
selection-background = #115761
selection-foreground = #eaffff
palette = 0=#03191e
palette = 1=#ff7669
palette = 2=#49d69b
palette = 3=#f9cf64
palette = 4=#67abff
palette = 5=#e98acf
palette = 6=#22cfdd
palette = 7=#b5dcd7
palette = 8=#779c9e
palette = 9=#ffaaa2
palette = 10=#83ffb7
palette = 11=#ffe996
palette = 12=#99d1ff
palette = 13=#ffb2e4
palette = 14=#74fbff
palette = 15=#efffff
bs-accent = #41f3da
bs-orange = #ffa663
bs-cmd-color = #8fe1ff
`,
  },
  {
    id: 'velvet-rope',
    mood: 'Midnight jazz club: burgundy velvet and rose',
    source: `
background = #2c0c1c
foreground = #ffe6ed
cursor-color = #ffa5cd
selection-background = #70324e
selection-foreground = #fff4f9
palette = 0=#1d0712
palette = 1=#ff616b
palette = 2=#8dd388
palette = 3=#eac459
palette = 4=#829fff
palette = 5=#eb70be
palette = 6=#68c7ce
palette = 7=#e5bfc9
palette = 8=#ab8091
palette = 9=#ff9793
palette = 10=#bcffa2
palette = 11=#ffe09b
palette = 12=#aac8ff
palette = 13=#ffa5ed
palette = 14=#99f5f5
palette = 15=#fff8fb
bs-accent = #ffa5cd
bs-orange = #ff955a
bs-cmd-color = #ffd393
`,
  },
  {
    id: 'plotter',
    mood: 'Blueprint cobalt and drafting-pen yellow',
    source: `
background = #06195c
foreground = #f1f5ff
cursor-color = #fff44c
selection-background = #2847ac
selection-foreground = #ffffff
palette = 0=#030d35
palette = 1=#ff7060
palette = 2=#48de65
palette = 3=#ffe228
palette = 4=#699eff
palette = 5=#f772ec
palette = 6=#15e0f4
palette = 7=#c4d2ff
palette = 8=#8194cd
palette = 9=#ff9b8c
palette = 10=#92ff87
palette = 11=#ffff78
palette = 12=#9bcaff
palette = 13=#ffaaff
palette = 14=#80ffff
palette = 15=#ffffff
bs-accent = #fff44c
bs-orange = #ffa336
bs-cmd-color = #6ffff0
`,
  },
  {
    id: 'fired-clay',
    mood: 'Terracotta workshop: copper and parchment',
    source: `
background = #26170f
foreground = #ffead4
cursor-color = #ff8b50
selection-background = #613a24
selection-foreground = #fff5df
palette = 0=#180f0b
palette = 1=#f9705c
palette = 2=#9dca70
palette = 3=#e8c04c
palette = 4=#7faaf2
palette = 5=#da83bd
palette = 6=#58c4c1
palette = 7=#dfc2aa
palette = 8=#a58774
palette = 9=#ff9c89
palette = 10=#c0e88b
palette = 11=#ffdf74
palette = 12=#a7cfff
palette = 13=#ffacdc
palette = 14=#8ae4db
palette = 15=#fffaf0
bs-accent = #ff8b50
bs-orange = #ffb265
bs-cmd-color = #f7cf92
`,
  },
  {
    id: 'silver-halide',
    mood: 'Photographic darkroom: silver on graphite',
    source: `
background = #303033
foreground = #f5f5f4
cursor-color = #ffffff
selection-background = #55555c
selection-foreground = #ffffff
palette = 0=#161619
palette = 1=#ef827d
palette = 2=#92c790
palette = 3=#d8c573
palette = 4=#86ace4
palette = 5=#cd91c6
palette = 6=#77c4c9
palette = 7=#d6d6d4
palette = 8=#9a9a9f
palette = 9=#ffa8a4
palette = 10=#b8e4af
palette = 11=#f6e497
palette = 12=#abcbff
palette = 13=#ebb5e5
palette = 14=#9de6ed
palette = 15=#ffffff
bs-accent = #e4e4e8
bs-orange = #ffad70
bs-cmd-color = #c3d2e7
`,
  },
  {
    id: 'seal-paper',
    mood: 'Japanese stationery with vermilion ink',
    source: `
background = #fff5df
foreground = #301e19
cursor-color = #a42419
selection-background = #f2c5a9
selection-foreground = #38150e
palette = 0=#251410
palette = 1=#a72b20
palette = 2=#246431
palette = 3=#786000
palette = 4=#264ba0
palette = 5=#902473
palette = 6=#00656d
palette = 7=#635349
palette = 8=#776354
palette = 9=#c22b24
palette = 10=#28783e
palette = 11=#886b00
palette = 12=#115bd1
palette = 13=#ab2986
palette = 14=#00777d
palette = 15=#413630
bs-accent = #a42419
bs-orange = #a33e00
bs-cmd-color = #135b48
`,
  },
  {
    id: 'ion-glass',
    mood: 'Ice glass with ultraviolet instruments',
    source: `
background = #eafaff
foreground = #081933
cursor-color = #5322c6
selection-background = #bccfff
selection-foreground = #0d1849
palette = 0=#071327
palette = 1=#a91936
palette = 2=#076431
palette = 3=#705b00
palette = 4=#0a40b0
palette = 5=#910d84
palette = 6=#005f70
palette = 7=#425770
palette = 8=#586c80
palette = 9=#c22637
palette = 10=#007742
palette = 11=#836900
palette = 12=#0756e3
palette = 13=#ad149a
palette = 14=#007482
palette = 15=#283954
bs-accent = #5322c6
bs-orange = #ad4000
bs-cmd-color = #004ba8
`,
  },
]
