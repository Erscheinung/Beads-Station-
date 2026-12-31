// Bundled themes in ghostty format, parsed by `parseGhosttyTheme`.
// `bs-accent`, `bs-orange` and `bs-cmd-color` are Beads Station extras: the
// interface accent and warm highlight are chosen per theme instead of being
// guessed from ANSI blue and yellow. Light or dark comes from the background.
import { parseGhosttyTheme, type ThemePalette } from '../lib/themeImport'
import { SIGNATURE_THEMES } from './signature'

const RAW_THEMES: Array<{ id: string; source: string }> = [
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Fahrenheit. The accent and orange keep the colours the interface already derived, so the look is unchanged; typed commands use its bright orange.
    id: 'fahrenheit',
    source: `
background = #000000
foreground = #ffffce
cursor-color = #bbbbbb
selection-background = #4e739f
selection-foreground = #ffffce
palette = 0=#1d1d1d
palette = 1=#cda074
palette = 2=#9e744d
palette = 3=#fecf75
palette = 4=#7f0e0f
palette = 5=#734c4d
palette = 6=#979797
palette = 7=#ffffce
palette = 8=#404040
palette = 9=#fecea0
palette = 10=#cc734d
palette = 11=#fd9f4d
palette = 12=#cb4a05
palette = 13=#4e739f
palette = 14=#fed04d
palette = 15=#ffffff
bs-accent = #d2ab8b
bs-orange = #fecf75
bs-cmd-color = #fd9f4d
`,
  },
  {
    id: 'tokyonight-storm',
    source: `
background = #24283b
foreground = #c0caf5
cursor-color = #c0caf5
selection-background = #364a82
selection-foreground = #c0caf5
palette = 0=#1d202f
palette = 1=#f7768e
palette = 2=#9ece6a
palette = 3=#e0af68
palette = 4=#7aa2f7
palette = 5=#bb9af7
palette = 6=#7dcfff
palette = 7=#a9b1d6
palette = 8=#414868
palette = 9=#f7768e
palette = 10=#9ece6a
palette = 11=#e0af68
palette = 12=#7aa2f7
palette = 13=#bb9af7
palette = 14=#7dcfff
palette = 15=#c0caf5
bs-accent = #7aa2f7
bs-orange = #ff9e64
`,
  },
  {
    id: 'catppuccin-mocha',
    source: `
background = #1e1e2e
foreground = #cdd6f4
cursor-color = #f5e0dc
selection-background = #585b70
selection-foreground = #cdd6f4
palette = 0=#45475a
palette = 1=#f38ba8
palette = 2=#a6e3a1
palette = 3=#f9e2af
palette = 4=#89b4fa
palette = 5=#f5c2e7
palette = 6=#94e2d5
palette = 7=#bac2de
palette = 8=#585b70
palette = 9=#f38ba8
palette = 10=#a6e3a1
palette = 11=#f9e2af
palette = 12=#89b4fa
palette = 13=#f5c2e7
palette = 14=#94e2d5
palette = 15=#a6adc8
bs-accent = #89b4fa
bs-orange = #fab387
`,
  },
  {
    id: 'gruvbox-dark',
    source: `
background = #282828
foreground = #ebdbb2
cursor-color = #ebdbb2
selection-background = #504945
selection-foreground = #ebdbb2
palette = 0=#282828
palette = 1=#cc241d
palette = 2=#98971a
palette = 3=#d79921
palette = 4=#458588
palette = 5=#b16286
palette = 6=#689d6a
palette = 7=#a89984
palette = 8=#928374
palette = 9=#fb4934
palette = 10=#b8bb26
palette = 11=#fabd2f
palette = 12=#83a598
palette = 13=#d3869b
palette = 14=#8ec07c
palette = 15=#ebdbb2
bs-accent = #83a598
bs-orange = #fe8019
`,
  },
  {
    // Cursor was #524f67 (nearly invisible on the background); now the foreground rose.
    id: 'rose-pine',
    source: `
background = #191724
foreground = #e0def4
cursor-color = #e0def4
selection-background = #403d52
selection-foreground = #e0def4
palette = 0=#26233a
palette = 1=#eb6f92
palette = 2=#31748f
palette = 3=#f6c177
palette = 4=#9ccfd8
palette = 5=#c4a7e7
palette = 6=#ebbcba
palette = 7=#e0def4
palette = 8=#6e6a86
palette = 9=#eb6f92
palette = 10=#31748f
palette = 11=#f6c177
palette = 12=#9ccfd8
palette = 13=#c4a7e7
palette = 14=#ebbcba
palette = 15=#e0def4
bs-accent = #9ccfd8
bs-orange = #f6c177
`,
  },
  {
    // White and bright white used to be the background colour (invisible text); they are now readable greys.
    id: 'one-light',
    source: `
background = #fafafa
foreground = #383a42
cursor-color = #526fff
selection-background = #dbe4fb
selection-foreground = #383a42
palette = 0=#383a42
palette = 1=#e45649
palette = 2=#50a14f
palette = 3=#c18401
palette = 4=#4078f2
palette = 5=#a626a4
palette = 6=#0184bc
palette = 7=#696c77
palette = 8=#4f525e
palette = 9=#e45649
palette = 10=#50a14f
palette = 11=#c18401
palette = 12=#4078f2
palette = 13=#a626a4
palette = 14=#0184bc
palette = 15=#383a42
bs-accent = #2f5bd0
bs-orange = #986801
`,
  },
  {
    // Official Dracula palette. Accent is its cyan: the interface keeps purple out of the accent role.
    id: 'dracula',
    source: `
background = #282a36
foreground = #f8f8f2
cursor-color = #f8f8f2
selection-background = #44475a
selection-foreground = #f8f8f2
palette = 0=#21222c
palette = 1=#ff5555
palette = 2=#50fa7b
palette = 3=#f1fa8c
palette = 4=#bd93f9
palette = 5=#ff79c6
palette = 6=#8be9fd
palette = 7=#f8f8f2
palette = 8=#6272a4
palette = 9=#ff6e6e
palette = 10=#69ff94
palette = 11=#ffffa5
palette = 12=#d6acff
palette = 13=#ff92df
palette = 14=#a4ffff
palette = 15=#ffffff
bs-accent = #8be9fd
bs-orange = #ffb86c
`,
  },
  {
    id: 'nord',
    source: `
background = #2e3440
foreground = #d8dee9
cursor-color = #d8dee9
selection-background = #434c5e
selection-foreground = #d8dee9
palette = 0=#3b4252
palette = 1=#bf616a
palette = 2=#a3be8c
palette = 3=#ebcb8b
palette = 4=#81a1c1
palette = 5=#b48ead
palette = 6=#88c0d0
palette = 7=#e5e9f0
palette = 8=#4c566a
palette = 9=#bf616a
palette = 10=#a3be8c
palette = 11=#ebcb8b
palette = 12=#81a1c1
palette = 13=#b48ead
palette = 14=#8fbcbb
palette = 15=#eceff4
bs-accent = #88c0d0
bs-orange = #d08770
`,
  },
  {
    id: 'kanagawa-wave',
    source: `
background = #1f1f28
foreground = #dcd7ba
cursor-color = #c8c093
selection-background = #2d4f67
selection-foreground = #c8c093
palette = 0=#090618
palette = 1=#c34043
palette = 2=#76946a
palette = 3=#c0a36e
palette = 4=#7e9cd8
palette = 5=#957fb8
palette = 6=#6a9589
palette = 7=#c8c093
palette = 8=#727169
palette = 9=#e82424
palette = 10=#98bb6c
palette = 11=#e6c384
palette = 12=#7fb4ca
palette = 13=#938aa9
palette = 14=#7aa89f
palette = 15=#dcd7ba
bs-accent = #7e9cd8
bs-orange = #ffa066
`,
  },
  {
    id: 'everforest-dark',
    source: `
background = #2d353b
foreground = #d3c6aa
cursor-color = #d3c6aa
selection-background = #475258
selection-foreground = #d3c6aa
palette = 0=#475258
palette = 1=#e67e80
palette = 2=#a7c080
palette = 3=#dbbc7f
palette = 4=#7fbbb3
palette = 5=#d699b6
palette = 6=#83c092
palette = 7=#d3c6aa
palette = 8=#5c6a72
palette = 9=#e67e80
palette = 10=#a7c080
palette = 11=#dbbc7f
palette = 12=#7fbbb3
palette = 13=#d699b6
palette = 14=#83c092
palette = 15=#e6dcc0
bs-accent = #a7c080
bs-orange = #e69875
`,
  },
  {
    // Official Solarized Light, except white and bright white (the background shades) are replaced by readable greys, and the accent is a darker blue so it reads on cream.
    id: 'solarized-light',
    source: `
background = #fdf6e3
foreground = #586e75
cursor-color = #586e75
selection-background = #eee8d5
selection-foreground = #586e75
palette = 0=#073642
palette = 1=#dc322f
palette = 2=#859900
palette = 3=#b58900
palette = 4=#268bd2
palette = 5=#d33682
palette = 6=#2aa198
palette = 7=#586e75
palette = 8=#002b36
palette = 9=#cb4b16
palette = 10=#586e75
palette = 11=#657b83
palette = 12=#839496
palette = 13=#6c71c4
palette = 14=#93a1a1
palette = 15=#073642
bs-accent = #1c6ea8
bs-orange = #cb4b16
`,
  },
  {
    id: 'github-dark',
    source: `
background = #0d1117
foreground = #e6edf3
cursor-color = #58a6ff
selection-background = #264f78
selection-foreground = #e6edf3
palette = 0=#484f58
palette = 1=#ff7b72
palette = 2=#3fb950
palette = 3=#d29922
palette = 4=#58a6ff
palette = 5=#bc8cff
palette = 6=#39c5cf
palette = 7=#b1bac4
palette = 8=#6e7681
palette = 9=#ffa198
palette = 10=#56d364
palette = 11=#e3b341
palette = 12=#79c0ff
palette = 13=#d2a8ff
palette = 14=#56d4dd
palette = 15=#f0f6fc
bs-accent = #58a6ff
bs-orange = #ffa657
`,
  },
  {
    id: 'github-light',
    source: `
background = #ffffff
foreground = #24292f
cursor-color = #0969da
selection-background = #b6e3ff
selection-foreground = #24292f
palette = 0=#24292f
palette = 1=#cf222e
palette = 2=#116329
palette = 3=#4d2d00
palette = 4=#0969da
palette = 5=#8250df
palette = 6=#1b7c83
palette = 7=#6e7781
palette = 8=#57606a
palette = 9=#a40e26
palette = 10=#1a7f37
palette = 11=#633c01
palette = 12=#218bff
palette = 13=#a475f9
palette = 14=#3192aa
palette = 15=#8c959f
bs-accent = #0969da
bs-orange = #bc4c00
`,
  },
  {
    id: 'monokai-pro',
    source: `
background = #2d2a2e
foreground = #fcfcfa
cursor-color = #fcfcfa
selection-background = #5b595c
selection-foreground = #fcfcfa
palette = 0=#403e41
palette = 1=#ff6188
palette = 2=#a9dc76
palette = 3=#ffd866
palette = 4=#fc9867
palette = 5=#ab9df2
palette = 6=#78dce8
palette = 7=#fcfcfa
palette = 8=#727072
palette = 9=#ff6188
palette = 10=#a9dc76
palette = 11=#ffd866
palette = 12=#fc9867
palette = 13=#ab9df2
palette = 14=#78dce8
palette = 15=#fcfcfa
bs-accent = #78dce8
bs-orange = #fc9867
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Catppuccin%20Macchiato. Accent and orange chosen from the scheme's own family.
    id: 'catppuccin-macchiato',
    source: `
background = #24273a
foreground = #cad3f5
cursor-color = #f4dbd6
selection-background = #f4dbd6
selection-foreground = #24273a
palette = 0=#494d64
palette = 1=#ed8796
palette = 2=#a6da95
palette = 3=#eed49f
palette = 4=#8aadf4
palette = 5=#f5bde6
palette = 6=#8bd5ca
palette = 7=#b8c0e0
palette = 8=#5b6078
palette = 9=#f2a7b2
palette = 10=#bde3b0
palette = 11=#f4e3c1
palette = 12=#adc5f7
palette = 13=#f493da
palette = 14=#a5ded6
palette = 15=#a5adcb
bs-accent = #8aadf4
bs-orange = #f5a97f
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Rose%20Pine%20Moon. Accent and orange chosen from the scheme's own family.
    id: 'rose-pine-moon',
    source: `
background = #232136
foreground = #e0def4
cursor-color = #e0def4
selection-background = #44415a
selection-foreground = #e0def4
palette = 0=#393552
palette = 1=#eb6f92
palette = 2=#3e8fb0
palette = 3=#f6c177
palette = 4=#9ccfd8
palette = 5=#c4a7e7
palette = 6=#ea9a97
palette = 7=#e0def4
palette = 8=#6e6a86
palette = 9=#eb6f92
palette = 10=#3e8fb0
palette = 11=#f6c177
palette = 12=#9ccfd8
palette = 13=#c4a7e7
palette = 14=#ea9a97
palette = 15=#e0def4
bs-accent = #c4a7e7
bs-orange = #f6c177
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/TokyoNight. Accent and orange chosen from the scheme's own family.
    id: 'tokyonight',
    source: `
background = #1a1b26
foreground = #c0caf5
cursor-color = #c0caf5
selection-background = #33467c
selection-foreground = #c0caf5
palette = 0=#15161e
palette = 1=#f7768e
palette = 2=#9ece6a
palette = 3=#e0af68
palette = 4=#7aa2f7
palette = 5=#bb9af7
palette = 6=#7dcfff
palette = 7=#a9b1d6
palette = 8=#414868
palette = 9=#ff899d
palette = 10=#9fe044
palette = 11=#faba4a
palette = 12=#8db0ff
palette = 13=#c7a9ff
palette = 14=#a4daff
palette = 15=#c0caf5
bs-accent = #7aa2f7
bs-orange = #ff9e64
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Kanagawa%20Dragon. Accent and orange chosen from the scheme's own family.
    id: 'kanagawa-dragon',
    source: `
background = #181616
foreground = #c5c9c5
cursor-color = #c8c093
selection-background = #c5c9c5
selection-foreground = #181616
palette = 0=#0d0c0c
palette = 1=#c4746e
palette = 2=#8a9a7b
palette = 3=#c4b28a
palette = 4=#8ba4b0
palette = 5=#a292a3
palette = 6=#8ea4a2
palette = 7=#c8c093
palette = 8=#a6a69c
palette = 9=#e46876
palette = 10=#87a987
palette = 11=#e6c384
palette = 12=#7fb4ca
palette = 13=#938aa9
palette = 14=#7aa89f
palette = 15=#c5c9c5
bs-accent = #7fb4ca
bs-orange = #b6927b
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Ayu%20Mirage. Accent and orange chosen from the scheme's own family.
    id: 'ayu-mirage',
    source: `
background = #1f2430
foreground = #cccac2
cursor-color = #ffcc66
selection-background = #409fff
selection-foreground = #1f2430
palette = 0=#171b24
palette = 1=#ed8274
palette = 2=#87d96c
palette = 3=#facc6e
palette = 4=#6dcbfa
palette = 5=#dabafa
palette = 6=#90e1c6
palette = 7=#c7c7c7
palette = 8=#686868
palette = 9=#f28779
palette = 10=#d5ff80
palette = 11=#ffd173
palette = 12=#73d0ff
palette = 13=#dfbfff
palette = 14=#95e6cb
palette = 15=#ffffff
bs-accent = #73d0ff
bs-orange = #ffad66
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Synthwave. Accent and orange chosen from the scheme's own family.
    id: 'synthwave',
    source: `
background = #000000
foreground = #dad9c7
cursor-color = #19cde6
selection-background = #19cde6
selection-foreground = #000000
palette = 0=#000000
palette = 1=#f6188f
palette = 2=#1ebb2b
palette = 3=#fdf834
palette = 4=#2186ec
palette = 5=#f85a21
palette = 6=#12c3e2
palette = 7=#ffffff
palette = 8=#7f7094
palette = 9=#f841a0
palette = 10=#25c141
palette = 11=#fdf454
palette = 12=#2f9ded
palette = 13=#f97137
palette = 14=#19cde6
palette = 15=#ffffff
bs-accent = #f841a0
bs-orange = #f97137
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Night%20Owl. Accent and orange chosen from the scheme's own family.
    id: 'night-owl',
    source: `
background = #011627
foreground = #d6deeb
cursor-color = #7e57c2
selection-background = #5f7e97
selection-foreground = #dfe5ee
palette = 0=#011627
palette = 1=#ef5350
palette = 2=#22da6e
palette = 3=#addb67
palette = 4=#82aaff
palette = 5=#c792ea
palette = 6=#21c7a8
palette = 7=#ffffff
palette = 8=#575656
palette = 9=#ef5350
palette = 10=#22da6e
palette = 11=#ffeb95
palette = 12=#82aaff
palette = 13=#c792ea
palette = 14=#7fdbca
palette = 15=#ffffff
bs-accent = #82aaff
bs-orange = #f78c6c
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Iceberg%20Dark. Accent and orange chosen from the scheme's own family.
    id: 'iceberg-dark',
    source: `
background = #161821
foreground = #c6c8d1
cursor-color = #c6c8d1
selection-background = #c6c8d1
selection-foreground = #161821
palette = 0=#1e2132
palette = 1=#e27878
palette = 2=#b4be82
palette = 3=#e2a478
palette = 4=#84a0c6
palette = 5=#a093c7
palette = 6=#89b8c2
palette = 7=#c6c8d1
palette = 8=#6b7089
palette = 9=#e98989
palette = 10=#c0ca8e
palette = 11=#e9b189
palette = 12=#91acd1
palette = 13=#ada0d3
palette = 14=#95c4ce
palette = 15=#d2d4de
bs-accent = #84a0c6
bs-orange = #e2a478
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Zenburn. Accent and orange chosen from the scheme's own family.
    id: 'zenburn',
    source: `
background = #3f3f3f
foreground = #dcdccc
cursor-color = #73635a
selection-background = #21322f
selection-foreground = #c2d87a
palette = 0=#4d4d4d
palette = 1=#7d5d5d
palette = 2=#60b48a
palette = 3=#f0dfaf
palette = 4=#5d6d7d
palette = 5=#dc8cc3
palette = 6=#8cd0d3
palette = 7=#dcdccc
palette = 8=#709080
palette = 9=#dca3a3
palette = 10=#c3bf9f
palette = 11=#e0cf9f
palette = 12=#94bff3
palette = 13=#ec93d3
palette = 14=#93e0e3
palette = 15=#ffffff
bs-accent = #8cd0d3
bs-orange = #dfaf8f
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Flexoki%20Dark. Accent and orange chosen from the scheme's own family.
    id: 'flexoki-dark',
    source: `
background = #100f0f
foreground = #cecdc3
cursor-color = #cecdc3
selection-background = #403e3c
selection-foreground = #cecdc3
palette = 0=#100f0f
palette = 1=#d14d41
palette = 2=#879a39
palette = 3=#d0a215
palette = 4=#4385be
palette = 5=#ce5d97
palette = 6=#3aa99f
palette = 7=#878580
palette = 8=#575653
palette = 9=#af3029
palette = 10=#66800b
palette = 11=#ad8301
palette = 12=#205ea6
palette = 13=#a02f6f
palette = 14=#24837b
palette = 15=#cecdc3
bs-accent = #4385be
bs-orange = #da702c
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Poimandres. Accent and orange chosen from the scheme's own family.
    id: 'poimandres',
    source: `
background = #1a1e28
foreground = #a6accd
cursor-color = #ffffff
selection-background = #a6accd
selection-foreground = #ffffff
palette = 0=#1a1e28
palette = 1=#d0679d
palette = 2=#5de4c7
palette = 3=#fffac2
palette = 4=#89ddff
palette = 5=#fcc5e9
palette = 6=#add7ff
palette = 7=#ffffff
palette = 8=#a6accd
palette = 9=#d0679d
palette = 10=#5de4c7
palette = 11=#fffac2
palette = 12=#add7ff
palette = 13=#fae4fc
palette = 14=#89ddff
palette = 15=#ffffff
bs-accent = #89ddff
bs-orange = #fffac2
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Melange%20Dark. Accent and orange chosen from the scheme's own family.
    id: 'melange-dark',
    source: `
background = #292522
foreground = #ece1d7
cursor-color = #ece1d7
selection-background = #ece1d7
selection-foreground = #403a36
palette = 0=#34302c
palette = 1=#bd8183
palette = 2=#78997a
palette = 3=#e49b5d
palette = 4=#7f91b2
palette = 5=#b380b0
palette = 6=#7b9695
palette = 7=#c1a78e
palette = 8=#867462
palette = 9=#d47766
palette = 10=#85b695
palette = 11=#ebc06d
palette = 12=#a3a9ce
palette = 13=#cf9bc2
palette = 14=#89b3b6
palette = 15=#ece1d7
bs-accent = #a3a9ce
bs-orange = #e49b5d
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Vesper. Accent and orange chosen from the scheme's own family.
    id: 'vesper',
    source: `
background = #101010
foreground = #ffffff
cursor-color = #acb1ab
selection-background = #988049
selection-foreground = #b9beb8
palette = 0=#101010
palette = 1=#f5a191
palette = 2=#90b99f
palette = 3=#e6b99d
palette = 4=#aca1cf
palette = 5=#e29eca
palette = 6=#ea83a5
palette = 7=#a0a0a0
palette = 8=#7e7e7e
palette = 9=#ff8080
palette = 10=#99ffe4
palette = 11=#ffc799
palette = 12=#b9aeda
palette = 13=#ecaad6
palette = 14=#f591b2
palette = 15=#ffffff
bs-accent = #99ffe4
bs-orange = #ffc799
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Selenized%20Dark. Accent and orange chosen from the scheme's own family.
    id: 'selenized-dark',
    source: `
background = #103c48
foreground = #adbcbc
cursor-color = #adbcbc
selection-background = #184956
selection-foreground = #53d6c7
palette = 0=#184956
palette = 1=#fa5750
palette = 2=#75b938
palette = 3=#dbb32d
palette = 4=#4695f7
palette = 5=#f275be
palette = 6=#41c7b9
palette = 7=#adbcbc
palette = 8=#72898f
palette = 9=#ff665c
palette = 10=#84c747
palette = 11=#ebc13d
palette = 12=#58a3ff
palette = 13=#ff84cd
palette = 14=#53d6c7
palette = 15=#cad8d9
bs-accent = #4695f7
bs-orange = #ed8649
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/CRT%20Amber. Accent and orange chosen from the scheme's own family.
    id: 'crt-amber',
    source: `
background = #1a1005
foreground = #fff3c4
cursor-color = #fff3c4
selection-background = #fff3c4
selection-foreground = #1a1005
palette = 0=#4c422f
palette = 1=#ef4444
palette = 2=#84cc16
palette = 3=#fde68a
palette = 4=#c084fc
palette = 5=#f97316
palette = 6=#f59e0b
palette = 7=#d8a657
palette = 8=#544435
palette = 9=#f26969
palette = 10=#9dd645
palette = 11=#fdeb9f
palette = 12=#cd9dfd
palette = 13=#fa8f45
palette = 14=#f7b13c
palette = 15=#fff3c4
bs-accent = #f59e0b
bs-orange = #fa8f45
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Catppuccin%20Latte. Accent and orange chosen from the scheme's own family.
    id: 'catppuccin-latte',
    source: `
background = #eff1f5
foreground = #4c4f69
cursor-color = #dc8a78
selection-background = #dc8a78
selection-foreground = #eff1f5
palette = 0=#bcc0cc
palette = 1=#d20f39
palette = 2=#40a02b
palette = 3=#df8e1d
palette = 4=#1e66f5
palette = 5=#ea76cb
palette = 6=#179299
palette = 7=#5c5f77
palette = 8=#acb0be
palette = 9=#e7103f
palette = 10=#46b02f
palette = 11=#e49931
palette = 12=#3878f6
palette = 13=#ef95d7
palette = 14=#19a1a8
palette = 15=#6c6f85
bs-accent = #1e66f5
bs-orange = #fe640b
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Rose%20Pine%20Dawn. Accent and orange chosen from the scheme's own family.
    id: 'rose-pine-dawn',
    source: `
background = #faf4ed
foreground = #575279
cursor-color = #575279
selection-background = #dfdad9
selection-foreground = #575279
palette = 0=#f2e9e1
palette = 1=#b4637a
palette = 2=#286983
palette = 3=#ea9d34
palette = 4=#56949f
palette = 5=#907aa9
palette = 6=#d7827e
palette = 7=#575279
palette = 8=#9893a5
palette = 9=#b4637a
palette = 10=#286983
palette = 11=#ea9d34
palette = 12=#56949f
palette = 13=#907aa9
palette = 14=#d7827e
palette = 15=#575279
bs-accent = #907aa9
bs-orange = #ea9d34
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/TokyoNight%20Day. Accent and orange chosen from the scheme's own family.
    id: 'tokyonight-day',
    source: `
background = #e1e2e7
foreground = #3760bf
cursor-color = #3760bf
selection-background = #99a7df
selection-foreground = #3760bf
palette = 0=#e9e9ed
palette = 1=#f52a65
palette = 2=#587539
palette = 3=#8c6c3e
palette = 4=#2e7de9
palette = 5=#9854f1
palette = 6=#007197
palette = 7=#6172b0
palette = 8=#a1a6c5
palette = 9=#ff4774
palette = 10=#5c8524
palette = 11=#a27629
palette = 12=#358aff
palette = 13=#a463ff
palette = 14=#007ea8
palette = 15=#3760bf
bs-accent = #2e7de9
bs-orange = #b15c00
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Kanagawa%20Lotus. Accent and orange chosen from the scheme's own family.
    id: 'kanagawa-lotus',
    source: `
background = #f2ecbc
foreground = #545464
cursor-color = #43436c
selection-background = #545464
selection-foreground = #f2ecbc
palette = 0=#1f1f28
palette = 1=#c84053
palette = 2=#6f894e
palette = 3=#77713f
palette = 4=#4d699b
palette = 5=#b35b79
palette = 6=#597b75
palette = 7=#545464
palette = 8=#8a8980
palette = 9=#d7474b
palette = 10=#6e915f
palette = 11=#836f4a
palette = 12=#6693bf
palette = 13=#624c83
palette = 14=#5e857a
palette = 15=#43436c
bs-accent = #4d699b
bs-orange = #cc6d00
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Everforest%20Light%20Med. Palette slots 7 and 15 are nudged toward black to reach 3:1 on the background. Accent and orange chosen from the scheme's own family.
    id: 'everforest-light-med',
    source: `
background = #efebd4
foreground = #5c6a72
cursor-color = #f57d26
selection-background = #eaedc8
selection-foreground = #5c6a72
palette = 0=#7a8478
palette = 1=#e67e80
palette = 2=#9ab373
palette = 3=#c1a266
palette = 4=#7fbbb3
palette = 5=#d699b6
palette = 6=#83c092
palette = 7=#868377
palette = 8=#a6b0a0
palette = 9=#f85552
palette = 10=#8da101
palette = 11=#dfa000
palette = 12=#3a94c5
palette = 13=#df69ba
palette = 14=#35a77c
palette = 15=#86847d
bs-accent = #3a94c5
bs-orange = #f57d26
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Gruvbox%20Light. Accent and orange chosen from the scheme's own family.
    id: 'gruvbox-light',
    source: `
background = #fbf1c7
foreground = #3c3836
cursor-color = #3c3836
selection-background = #3c3836
selection-foreground = #fbf1c7
palette = 0=#fbf1c7
palette = 1=#cc241d
palette = 2=#98971a
palette = 3=#d79921
palette = 4=#458588
palette = 5=#b16286
palette = 6=#689d6a
palette = 7=#7c6f64
palette = 8=#928374
palette = 9=#9d0006
palette = 10=#79740e
palette = 11=#b57614
palette = 12=#076678
palette = 13=#8f3f71
palette = 14=#427b58
palette = 15=#3c3836
bs-accent = #076678
bs-orange = #af3a03
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Dayfox. Palette slots 7 and 15 are nudged toward black to reach 3:1 on the background. Accent and orange chosen from the scheme's own family.
    id: 'dayfox',
    source: `
background = #f6f2ee
foreground = #3d2b5a
cursor-color = #3d2b5a
selection-background = #e7d2be
selection-foreground = #3d2b5a
palette = 0=#352c24
palette = 1=#a5222f
palette = 2=#396847
palette = 3=#ac5402
palette = 4=#2848a9
palette = 5=#6e33ce
palette = 6=#287980
palette = 7=#8f8983
palette = 8=#534c45
palette = 9=#b3434e
palette = 10=#577f63
palette = 11=#b86e28
palette = 12=#4863b6
palette = 13=#8452d5
palette = 14=#488d93
palette = 15=#8c8884
bs-accent = #2848a9
bs-orange = #ac5402
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Ayu%20Light. Palette slots 7 and 15 are nudged toward black to reach 3:1 on the background. Accent and orange chosen from the scheme's own family.
    id: 'ayu-light',
    source: `
background = #f8f9fa
foreground = #5c6166
cursor-color = #ffaa33
selection-background = #035bd6
selection-foreground = #f8f9fa
palette = 0=#000000
palette = 1=#ea6c6d
palette = 2=#6cbf43
palette = 3=#eca944
palette = 4=#3199e1
palette = 5=#9e75c7
palette = 6=#46ba94
palette = 7=#909090
palette = 8=#686868
palette = 9=#f07171
palette = 10=#86b300
palette = 11=#f2ae49
palette = 12=#399ee6
palette = 13=#a37acc
palette = 14=#4cbf99
palette = 15=#8d8d8d
bs-accent = #399ee6
bs-orange = #fa8d3e
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Light%20Owl. Palette slots 7 and 15 are nudged toward black to reach 3:1 on the background. Accent and orange chosen from the scheme's own family.
    id: 'light-owl',
    source: `
background = #fbfbfb
foreground = #403f53
cursor-color = #403f53
selection-background = #e0e0e0
selection-foreground = #403f53
palette = 0=#403f53
palette = 1=#de3d3b
palette = 2=#08916a
palette = 3=#e0af02
palette = 4=#288ed7
palette = 5=#d6438a
palette = 6=#2aa298
palette = 7=#929292
palette = 8=#989fb1
palette = 9=#de3d3b
palette = 10=#08916a
palette = 11=#daaa01
palette = 12=#288ed7
palette = 13=#d6438a
palette = 14=#2aa298
palette = 15=#909090
bs-accent = #288ed7
bs-orange = #f76d47
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Iceberg%20Light. Accent and orange chosen from the scheme's own family.
    id: 'iceberg-light',
    source: `
background = #e8e9ec
foreground = #33374c
cursor-color = #33374c
selection-background = #33374c
selection-foreground = #e8e9ec
palette = 0=#dcdfe7
palette = 1=#cc517a
palette = 2=#668e3d
palette = 3=#c57339
palette = 4=#2d539e
palette = 5=#7759b4
palette = 6=#3f83a6
palette = 7=#33374c
palette = 8=#8389a3
palette = 9=#cc3768
palette = 10=#598030
palette = 11=#b6662d
palette = 12=#22478e
palette = 13=#6845ad
palette = 14=#327698
palette = 15=#262a3f
bs-accent = #2d539e
bs-orange = #c57339
`,
  },
  {
    // Verified against https://raw.githubusercontent.com/mbadolato/iTerm2-Color-Schemes/master/ghostty/Flexoki%20Light. Palette slots 15 are nudged toward black to reach 3:1 on the background. Accent and orange chosen from the scheme's own family.
    id: 'flexoki-light',
    source: `
background = #fffcf0
foreground = #100f0f
cursor-color = #100f0f
selection-background = #cecdc3
selection-foreground = #100f0f
palette = 0=#100f0f
palette = 1=#af3029
palette = 2=#66800b
palette = 3=#ad8301
palette = 4=#205ea6
palette = 5=#a02f6f
palette = 6=#24837b
palette = 7=#6f6e69
palette = 8=#b7b5ac
palette = 9=#d14d41
palette = 10=#879a39
palette = 11=#d0a215
palette = 12=#4385be
palette = 13=#ce5d97
palette = 14=#3aa99f
palette = 15=#909089
bs-accent = #205ea6
bs-orange = #bc5215
`,
  },
]

/** Beads Station's own themes come first: they are the ones made for it. */
export const BUNDLED_THEMES: ThemePalette[] = [...SIGNATURE_THEMES, ...RAW_THEMES].map(({ id, source }) =>
  parseGhosttyTheme(id, source),
)

/** Fallback for a saved id that no longer exists, and the pre-0.2.5 shared default. */
export const DEFAULT_THEME_ID = 'tokyonight-storm'
/** What a fresh install shows: Fahrenheit in the terminal view, One Light in the Designer. */
export const DEFAULT_TERMINAL_THEME_ID = 'fahrenheit'
export const DEFAULT_DESIGNER_THEME_ID = 'one-light'
/** Pair used by "Match system appearance" until the user picks others. */
export const DEFAULT_LIGHT_THEME_ID = 'one-light'
export const DEFAULT_DARK_THEME_ID = DEFAULT_THEME_ID
