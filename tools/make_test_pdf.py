# Test-PDF: A3 quer, Seite 1 Grundriss M 1:50 mit PDF-Ebenen, Seite 2 Detail M 1:10
import pymupdf, sys
mm = 72 / 25.4
doc = pymupdf.open()
oc_ax = doc.add_ocg('A_Achsen'); oc_w = doc.add_ocg('A_Wand_tragend'); oc_d = doc.add_ocg('Bemassung'); oc_t = doc.add_ocg('Text')
p = doc.new_page(width=420 * mm, height=297 * mm)
def P(x, y, ox=40, oy=250, s=50):  # Weltmaß in mm → Papier
    return pymupdf.Point((ox + x / s) * mm, (oy - y / s) * mm)
for x in [0, 6000, 12000, 18000]:
    p.draw_line(P(x, -1000), P(x, 11000), color=(1, 0, 0), width=0.3, dashes='[6 2 1 2] 0', oc=oc_ax)
for y in [0, 5000, 10000]:
    p.draw_line(P(-1000, y), P(19000, y), color=(1, 0, 0), width=0.3, dashes='[6 2 1 2] 0', oc=oc_ax)
# Wände 24 cm
for (x0, y0, x1, y1) in [(-120, -120, 18120, 120), (-120, 9880, 18120, 10120), (-120, -120, 120, 10120), (17880, -120, 18120, 10120), (5880, 120, 6120, 9880)]:
    p.draw_rect(pymupdf.Rect(P(x0, y1), P(x1, y0)), color=(0, 0, 0), fill=(0.75, 0.75, 0.75), width=0.5, oc=oc_w)
# Öffnung (Bogen)
p.draw_circle(P(12000, 5000), 900 / 50 * mm, color=(0, 0, 0), width=0.4, oc=oc_w)
# Bemaßung
for x0, x1 in [(0, 6000), (6000, 12000), (12000, 18000)]:
    p.draw_line(P(x0, -2000), P(x1, -2000), color=(0, 0.5, 0), width=0.25, oc=oc_d)
    p.insert_text(P((x0 + x1) / 2 - 300, -1850), f'{x1 - x0}', fontsize=9, color=(0, 0.5, 0), oc=oc_d)
p.insert_text(P(1000, 8500), 'Pos. 1  Stahlbetondecke d = 22 cm', fontsize=10, oc=oc_t)
# Plankopf (ohne Ebene)
p.draw_rect(pymupdf.Rect(300 * mm, 255 * mm, 410 * mm, 290 * mm), color=(0, 0, 0), width=0.6)
p.insert_text(pymupdf.Point(305 * mm, 265 * mm), 'Grundriss EG', fontsize=12)
p.insert_text(pymupdf.Point(305 * mm, 275 * mm), 'Maßstab 1:50', fontsize=10)
# Seite 2: Detail 1:10
p2 = doc.new_page(width=420 * mm, height=297 * mm)
def Q(x, y): return P(x, y, 60, 230, 10)
p2.draw_rect(pymupdf.Rect(Q(0, 1000), Q(240, 0)), color=(0, 0, 0), fill=(0.8, 0.8, 0.8), width=0.5)
p2.draw_rect(pymupdf.Rect(Q(240, 1000), Q(1500, 780)), color=(0, 0, 0), fill=(0.9, 0.9, 0.9), width=0.5)
p2.insert_text(pymupdf.Point(305 * mm, 275 * mm), 'Detail Auflager  M 1:10', fontsize=10)
doc.save(sys.argv[1])
print('ok')
