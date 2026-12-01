# IM 비서 앱 아이콘 세트 생성 (회색→복숭아 그라데이션 + 검은 원 + 흰 체크 + 코랄 반짝임)
from PIL import Image, ImageDraw
import math
OUT='/home/claude/imbiseo/assets/'
INK=(23,23,26); CORAL=(242,135,107)

def grad(n, a=(243,238,234), b=(247,195,170), c=(228,226,224)):
    im=Image.new('RGB',(n,n))
    px=im.load()
    for y in range(n):
        for x in range(n):
            t=(x*0.35+y*0.65)/n
            if t<0.45:
                k=t/0.45; col=tuple(int(c[i]+(a[i]-c[i])*k) for i in range(3))
            else:
                k=(t-0.45)/0.55; col=tuple(int(a[i]+(b[i]-a[i])*k) for i in range(3))
            px[x,y]=col
    return im

def sparkle(d, cx, cy, r, fill):
    pts=[]
    for i in range(8):
        ang=math.pi/4*i - math.pi/2
        rr = r if i%2==0 else r*0.32
        pts.append((cx+rr*math.cos(ang), cy+rr*math.sin(ang)))
    d.polygon(pts, fill=fill)

def mark(n, scale=1.0, transparent=False, mono=None):
    S=4; N=n*S
    im=Image.new('RGBA',(N,N),(0,0,0,0))
    d=ImageDraw.Draw(im)
    R=N*0.30*scale; cx=N*0.5; cy=N*0.53
    ink = mono or INK+(255,)
    d.ellipse([cx-R,cy-R,cx+R,cy+R], fill=ink)
    w=R*0.17
    p1=(cx-R*0.42, cy+R*0.02); p2=(cx-R*0.10, cy+R*0.33); p3=(cx+R*0.45, cy-R*0.30)
    white=(255,255,255,255) if not mono else (0,0,0,0)
    d.line([p1,p2,p3], fill=white, width=int(w), joint='curve')
    for p in (p1,p3):
        d.ellipse([p[0]-w/2,p[1]-w/2,p[0]+w/2,p[1]+w/2], fill=white)
    sparkle(d, cx+R*0.86, cy-R*0.88, R*0.36, mono or CORAL+(255,))
    return im.resize((n,n), Image.LANCZOS)

# iOS 아이콘 (불투명)
bg=grad(1024).convert('RGBA'); bg.alpha_composite(mark(1024)); bg.convert('RGB').save(OUT+'icon.png')
# 스플래시 아이콘 (투명 배경)
mark(1024, 0.9).save(OUT+'splash-icon.png')
# 안드로이드 적응형: 배경/전경/모노크롬
grad(512).save(OUT+'android-icon-background.png')
mark(512, 0.62).save(OUT+'android-icon-foreground.png')
mark(512, 0.62, mono=(0,0,0,255)).save(OUT+'android-icon-monochrome.png')
# 파비콘
f=grad(192).convert('RGBA'); f.alpha_composite(mark(192)); f.resize((48,48),Image.LANCZOS).save(OUT+'favicon.png')
# 미리보기
f=grad(1024).convert('RGBA'); f.alpha_composite(mark(1024)); f.convert('RGB').resize((256,256)).save('/tmp/icon_preview.png')
print('ok')
