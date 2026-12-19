# Tło instalatora .dmg (660×420 + @2x) w barwach ikony Craftmate.  python3 build/dmg/rysuj-tlo.py build/dmg
import cairocffi as cairo, math, sys
W, H = 660, 420
def cube(c, cx, cy, a, alpha):
    h = a * 0.58
    top = [(cx, cy - a * .9), (cx + a, cy - a * .9 + h), (cx, cy - a * .9 + 2 * h), (cx - a, cy - a * .9 + h)]
    def poly(p, col):
        c.move_to(*p[0]); [c.line_to(*q) for q in p[1:]]; c.close_path(); c.set_source_rgba(*col, alpha); c.fill()
    poly(top, (.36, .72, .36))
    poly([top[3], top[2], (top[2][0], top[2][1] + a), (top[3][0], top[3][1] + a)], (.55, .36, .24))
    poly([top[2], top[1], (top[1][0], top[1][1] + a), (top[2][0], top[2][1] + a)], (.42, .27, .18))
def draw(scale, out):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W * scale, H * scale); c = cairo.Context(s); c.scale(scale, scale)
    # jasne tło (podpisy ikon w Finderze są ciemne) z lekkim chłodnym odcieniem
    g = cairo.LinearGradient(0, 0, 0, H); g.add_color_stop_rgb(0, .975, .985, .995); g.add_color_stop_rgb(1, .925, .945, .965)
    c.set_source(g); c.paint()
    # górny pas w kolorze ikony
    g = cairo.LinearGradient(0, 0, W, 112); g.add_color_stop_rgb(0, .13, .20, .33); g.add_color_stop_rgb(1, .08, .12, .21)
    c.rectangle(0, 0, W, 112); c.set_source(g); c.fill()
    rg = cairo.RadialGradient(W * .72, -20, 10, W * .72, -20, 300); rg.add_color_stop_rgba(0, .35, .75, .85, .30); rg.add_color_stop_rgba(1, .35, .75, .85, 0)
    c.rectangle(0, 0, W, 112); c.set_source(rg); c.fill()
    # rząd małych sześcianów w tle pasa
    c.save(); c.rectangle(0, 0, W, 112); c.clip()
    for i, x in enumerate(range(-10, W + 40, 64)):
        cube(c, x, 100 - (i % 2) * 14, 16, .12)
    c.restore()
    # tytuł i podtytuł
    c.select_font_face('DejaVu Sans', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD); c.set_font_size(26)
    t = 'Craftmate'; e = c.text_extents(t); c.set_source_rgb(1, 1, 1); c.move_to(W / 2 - e[4] / 2, 54); c.show_text(t)
    c.select_font_face('DejaVu Sans', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL); c.set_font_size(13.5)
    t = 'Przeciągnij ikonę do folderu Aplikacje'; e = c.text_extents(t); c.set_source_rgba(1, 1, 1, .75); c.move_to(W / 2 - e[4] / 2, 82); c.show_text(t)
    # strzałka: zielona jak trawa na ikonie
    y = 205; x0, x1 = 262, 398
    c.set_line_cap(cairo.LINE_CAP_ROUND); c.set_line_join(cairo.LINE_JOIN_ROUND)
    c.set_source_rgba(.30, .62, .31, .95); c.set_line_width(7)
    for i in range(3):
        a = x0 + i * 34; c.move_to(a, y); c.line_to(a + 18, y); c.stroke()
    c.move_to(364, y); c.line_to(x1 - 2, y); c.stroke()
    c.move_to(x1 - 22, y - 20); c.line_to(x1, y); c.line_to(x1 - 22, y + 20); c.stroke()
    # stopka
    c.set_font_size(11.5); c.set_source_rgb(.40, .45, .52)
    t = 'Pierwsze uruchomienie: prawy klik na aplikację → Otwórz'; e = c.text_extents(t); c.move_to(W / 2 - e[4] / 2, H - 34); c.show_text(t)
    s.write_to_png(out)
draw(1, sys.argv[1] + '/background.png'); draw(2, sys.argv[1] + '/background@2x.png')
