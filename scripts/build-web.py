"""IM Keeper 웹판 한 파일로 만들기:  npx expo export -p web && python3 scripts/build-web.py <출력경로>
- JS 를 html 안에 넣어 한 파일로 (어디에 올려도 동작)
- 600~1023px 화면에서는 휴대폰 폭(480px)으로 가운데 보이게 (1024px 이상은 앱이 직접 데스크탑 레이아웃). body 에 transform 을 줘서
  팝업 창(Modal, position:fixed)도 그 폭 안에 갇히게 함."""
import re, sys
d = 'dist'
html = open(d + '/index.html').read()
html = re.sub(r'<script src="([^"]+)"[^>]*></script>', lambda m: '<script>' + open(d + m.group(1)).read().replace('</script', '<\\/script') + '</script>', html)
html = re.sub(r'<link rel="preload"[^>]*>', '', html)
html = re.sub(r'<link rel="icon"[^>]*>', '', html)
css = """<style id="phone-frame">
@media (min-width: 600px) and (max-width: 1023px) {
  html { background: #E4DED8; }
  body { max-width: 480px; margin: 0 auto !important; transform: translateZ(0); overflow: hidden;
         box-shadow: 0 0 0 1px rgba(0,0,0,.06), 0 20px 60px rgba(0,0,0,.18); }
}
</style>"""
html = html.replace('</head>', css + '</head>', 1)
for out in sys.argv[1:]:
    open(out, 'w').write(html)
print(len(html))
