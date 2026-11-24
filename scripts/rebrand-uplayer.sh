#!/bin/bash
# Rebrand: ВОЛНА / VOLNA -> UPlayer across metadata, i18n (19 langs), components.
set -e
cd /home/z/my-project

F_I18N=src/lib/i18n.ts
F_LANGS=src/lib/i18n-langs.ts
F_LANGS2=src/lib/i18n-langs-more.ts
F_LAYOUT=src/app/layout.tsx
F_MANIFEST=src/app/manifest.ts
F_PROFILE=src/components/volna/profile-tab.tsx
F_ROOMS=src/lib/room-server.ts
F_ROOMSCR=src/components/volna/room-screen.tsx
F_SW=public/sw.js

# 1) Russian case forms BEFORE generic replace
sed -i 's/Слушай бесплатно на ВОЛНЕ/Слушай бесплатно в UPlayer/' $F_I18N
sed -i 's/Доступна новая версия ВОЛНЫ/Доступна новая версия UPlayer/' $F_I18N
sed -i 's/Добавьте ВОЛНУ на рабочий стол/Добавьте UPlayer на рабочий стол/' $F_I18N

# 2) layout description: drop "аналог VOLNA FREE MUSIC" (self-reference after rebrand)
sed -i 's/Бесплатный аналог VOLNA FREE MUSIC\./Полностью бесплатно./' $F_LAYOUT

# 3) generic replace everywhere
sed -i 's/ВОЛНА/UPlayer/g; s/VOLNA/UPlayer/g' \
  $F_I18N $F_LANGS $F_LANGS2 $F_LAYOUT $F_MANIFEST \
  $F_PROFILE $F_ROOMS $F_ROOMSCR $F_SW

# 4) grammar tails
sed -i 's/na UPlayer/no UPlayer/' $F_LANGS2                      # pt: "Ouça grátis no UPlayer"
sed -i "s/UPlayer'yı/UPlayer'ı/" $F_LANGS                        # tr accusative
sed -i 's/UPlayernı/UPlayerı/' $F_LANGS                          # az accusative

# 5) verify nothing left
echo "--- leftovers (expect none) ---"
grep -rn "ВОЛН\|VOLNA" src public --include=*.ts --include=*.tsx --include=*.js | grep -v "волна" || echo "clean"
echo "--- spot checks ---"
grep -n "share_text\|update_available\|profile_install_hint" $F_I18N | head -6
grep -n "name:\|short_name" $F_MANIFEST | head -3
grep -n "title:" $F_LAYOUT | head -4
grep -n "UPlayer" $F_ROOMS | head -2
