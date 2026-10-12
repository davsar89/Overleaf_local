# TeX Live for Linux, installed by scripts/prepare-runtime.sh (TEXDIR is appended there).
# Windows uses MiKTeX, which downloads a missing package on first use; TeX Live does not,
# so this takes the collections most papers draw on, without documentation or sources
# (1.7 GB). Left out: the extra fonts, CJK, Cyrillic, Greek and other languages,
# ConTeXt, music and games. scripts/prepare-runtime.sh also installs the MiKTeX list in
# config/tex-packages.txt, so both systems have at least the same packages.
selected_scheme scheme-custom
binary_x86_64-linux 1
collection-basic 1
collection-latex 1
collection-latexrecommended 1
collection-latexextra 1
collection-fontsrecommended 1
collection-xetex 1
collection-luatex 1
collection-bibtexextra 1
collection-binextra 1
collection-mathscience 1
collection-pictures 1
collection-plaingeneric 1
collection-publishers 1
collection-langenglish 1
collection-langeuropean 1
collection-langfrench 1
collection-langgerman 1
collection-langitalian 1
collection-langportuguese 1
collection-langspanish 1
# Portable: kpathsea finds the tree from its binaries, so the tree works from /opt.
instopt_portable 1
instopt_adjustpath 0
instopt_adjustrepo 1
instopt_letter 0
instopt_write18_restricted 1
tlpdbopt_autobackup 0
tlpdbopt_install_docfiles 0
tlpdbopt_install_srcfiles 0
tlpdbopt_create_formats 1
