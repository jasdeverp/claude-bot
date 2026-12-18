import cairocffi as cairo, math, sys
W, H = 660, 420
def draw(scale, out):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W*scale, H*scale); c = cairo.Context(s); c.scale(scale, scale)
    g = cairo.LinearGradient(0, 0, 0, H); g.add_color_stop_rgb(0, 0.995, 0.975, 0.96); g.add_color_stop_rgb(1, 0.965, 0.925, 0.90)
    c.set_source(g); c.paint()
    # delikatne koła w tle (akcent aplikacji)
    for (x, y, r, a) in [(600, 40, 160, .07), (40, 400, 190, .06)]:
        rg = cairo.RadialGradient(x, y, 0, x, y, r); rg.add_color_stop_rgba(0, .85, .47, .34, a); rg.add_color_stop_rgba(1, .85, .47, .34, 0)
        c.set_source(rg); c.arc(x, y, r, 0, 2*math.pi); c.fill()
    # tytuł
    c.select_font_face('DejaVu Sans', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD); c.set_font_size(24)
    t = 'Claude Bot'; e = c.text_extents(t); c.set_source_rgb(.16, .14, .13); c.move_to(W/2 - e[4]/2, 58); c.show_text(t)
    c.select_font_face('DejaVu Sans', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL); c.set_font_size(13.5)
    t = 'Przeciągnij ikonę do folderu Aplikacje'; e = c.text_extents(t); c.set_source_rgb(.42, .38, .36); c.move_to(W/2 - e[4]/2, 84); c.show_text(t)
    # strzałka między ikonami (ikony: x=175 i x=485, y=205)
    y = 205; x0, x1 = 262, 398
    c.set_line_cap(cairo.LINE_CAP_ROUND); c.set_line_join(cairo.LINE_JOIN_ROUND)
    c.set_source_rgba(.85, .47, .34, .95); c.set_line_width(7)
    for i in range(3):  # przerywana strzałka „ruchu”
        a = x0 + i * 34; c.move_to(a, y); c.line_to(a + 18, y); c.stroke()
    c.move_to(364, y); c.line_to(x1 - 2, y); c.stroke()  # trzon dochodzi do grota
    c.move_to(x1 - 22, y - 20); c.line_to(x1, y); c.line_to(x1 - 22, y + 20); c.stroke()
    # stopka
    c.set_font_size(11.5); c.set_source_rgb(.55, .5, .48)
    t = 'Pierwsze uruchomienie: prawy klik na aplikację → Otwórz'; e = c.text_extents(t); c.move_to(W/2 - e[4]/2, H - 34); c.show_text(t)
    s.write_to_png(out)
draw(1, sys.argv[1] + '/background.png'); draw(2, sys.argv[1] + '/background@2x.png')
