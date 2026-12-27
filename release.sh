#!/bin/sh
# Run before each push. Stamps asset links so phones never mix files from two versions.
v=$(date +%Y%m%d%H%M%S)
sed -i.bak -E "s#(assets/(style\.css|app\.js|icon\.svg))(\?v=[0-9]+)?\"#\1?v=$v\"#g" index.html
sed -i.bak -E "s#(\./(store|scene|qrcode\.min)\.js)(\?v=[0-9]+)?'#\1?v=$v'#g" assets/app.js
rm -f index.html.bak assets/app.js.bak
