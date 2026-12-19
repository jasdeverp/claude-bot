# Ikona Craftmate (sześcian z trawą + iskra) – python3 build/rysuj-ikone.py build  → icon.png i icon.icns
import cairocffi as cairo, math, struct, io, sys
def draw(S):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S); c = cairo.Context(s); c.scale(S/1024, S/1024)
    # zaokrąglony kwadrat (siatka ikon macOS: 824 px w 1024)
    x0, y0, w, r = 100, 100, 824, 185
    c.new_sub_path()
    c.arc(x0+w-r, y0+r, r, -math.pi/2, 0); c.arc(x0+w-r, y0+w-r, r, 0, math.pi/2)
    c.arc(x0+r, y0+w-r, r, math.pi/2, math.pi); c.arc(x0+r, y0+r, r, math.pi, 3*math.pi/2); c.close_path()
    g = cairo.LinearGradient(0, 100, 0, 924); g.add_color_stop_rgb(0, .13, .20, .33); g.add_color_stop_rgb(1, .06, .09, .16)
    c.set_source(g); c.fill_preserve(); c.save(); c.clip()
    rg = cairo.RadialGradient(512, 430, 40, 512, 430, 520); rg.add_color_stop_rgba(0, .35, .75, .85, .35); rg.add_color_stop_rgba(1, .35, .75, .85, 0)
    c.set_source(rg); c.paint(); c.restore()
    # izometryczny sześcian
    cx, cy, a = 512, 540, 250; h = a*0.58
    top = [(cx, cy-a*0.9), (cx+a, cy-a*0.9+h), (cx, cy-a*0.9+2*h), (cx-a, cy-a*0.9+h)]
    L = [top[3], top[2], (top[2][0], top[2][1]+a*1.05), (top[3][0], top[3][1]+a*1.05)]
    R = [top[2], top[1], (top[1][0], top[1][1]+a*1.05), (top[2][0], top[2][1]+a*1.05)]
    def poly(p, col):
        c.move_to(*p[0]); [c.line_to(*q) for q in p[1:]]; c.close_path(); c.set_source_rgb(*col); c.fill()
    poly(L, (.55, .36, .24)); poly(R, (.42, .27, .18))
    poly(top, (.36, .72, .36))
    # pas trawy na bokach
    gL = [L[0], L[1], (L[1][0], L[1][1]+a*0.22), (L[0][0], L[0][1]+a*0.22)]
    gR = [R[0], R[1], (R[1][0], R[1][1]+a*0.22), (R[0][0], R[0][1]+a*0.22)]
    poly(gL, (.30, .62, .31)); poly(gR, (.24, .52, .26))
    # krawędzie
    c.set_line_width(6); c.set_source_rgba(1, 1, 1, .25)
    c.move_to(*top[3]); c.line_to(*top[2]); c.line_to(*top[1]); c.stroke()
    c.move_to(*top[2]); c.line_to(top[2][0], top[2][1]+a*1.05); c.stroke()
    # iskra (pomocnik) w prawym górnym rogu
    def spark(x, y, R, col):
        c.move_to(x, y-R)
        for k in range(4):
            ang = -math.pi/2 + k*math.pi/2
            c.curve_to(x+math.cos(ang)*R*0.12+math.cos(ang+math.pi/2)*R*0.12, y+math.sin(ang)*R*0.12+math.sin(ang+math.pi/2)*R*0.12,
                       x+math.cos(ang+math.pi/2)*R*0.12, y+math.sin(ang+math.pi/2)*R*0.12,
                       x+math.cos(ang+math.pi/2)*R, y+math.sin(ang+math.pi/2)*R)
        c.close_path(); c.set_source_rgb(*col); c.fill()
    spark(735, 290, 95, (1, .86, .45)); spark(800, 420, 42, (1, .93, .7))
    buf = io.BytesIO(); s.write_to_png(buf); return buf.getvalue()
out = sys.argv[1]
open(out + '/icon.png', 'wb').write(draw(1024))
# .icns z gotowymi PNG (ic07..ic10 + retina ic11..ic14)
types = [(b'ic07', 128), (b'ic08', 256), (b'ic09', 512), (b'ic10', 1024), (b'ic11', 32), (b'ic12', 64), (b'ic13', 256), (b'ic14', 512)]
body = b''.join(t + struct.pack('>I', len(d) + 8) + d for t, d in ((t, draw(n)) for t, n in types))
open(out + '/icon.icns', 'wb').write(b'icns' + struct.pack('>I', len(body) + 8) + body)
