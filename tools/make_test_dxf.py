import ezdxf, math, sys
from ezdxf.enums import TextEntityAlignment
doc = ezdxf.new('R2018', setup=True); doc.header['$INSUNITS']=4
msp = doc.modelspace()
for n,c in [('Achsen',1),('Beton',7),('Stahl',5),('Bemassung',3),('Text',2),('Schraffur',8)]:
    doc.layers.add(n, color=c)
doc.layers.get('Achsen').dxf.linetype='DASHDOT' if 'DASHDOT' in doc.linetypes else 'CONTINUOUS'
# grid 6m x 5m
for i,x in enumerate([0,6000,12000,18000]):
    msp.add_line((x,-1000),(x,11000),dxfattribs={'layer':'Achsen'})
    msp.add_circle((x,11400),400,dxfattribs={'layer':'Achsen'})
    msp.add_text(str(i+1),height=350,dxfattribs={'layer':'Achsen'}).set_placement((x,11400),align=TextEntityAlignment.MIDDLE_CENTER)
for j,y in enumerate([0,5000,10000]):
    msp.add_line((-1000,y),(19000,y),dxfattribs={'layer':'Achsen'})
    msp.add_text('ABC'[j],height=350,dxfattribs={'layer':'Achsen'}).set_placement((-1400,y),align=TextEntityAlignment.MIDDLE_CENTER)
# column block 300x300 with hatch
blk = doc.blocks.new('STUETZE_30')
blk.add_lwpolyline([(-150,-150),(150,-150),(150,150),(-150,150)],close=True,dxfattribs={'layer':'0'})
h=blk.add_hatch(color=8); h.paths.add_polyline_path([(-150,-150),(150,-150),(150,150),(-150,150)],is_closed=True)
for x in [0,6000,12000,18000]:
    for y in [0,5000,10000]:
        msp.add_blockref('STUETZE_30',(x,y),dxfattribs={'layer':'Beton','rotation':0})
# walls / slab outline
msp.add_lwpolyline([(-150,-150),(18150,-150),(18150,10150),(-150,10150)],close=True,dxfattribs={'layer':'Beton','const_width':0})
# steel beam HEB in plan as double line + rotated block
msp.add_lwpolyline([(0,2400),(6000,2400),(6000,2600),(0,2600)],close=True,dxfattribs={'layer':'Stahl'})
msp.add_text('HEB 200, S235',height=200,rotation=0,dxfattribs={'layer':'Text'}).set_placement((3000,2750),align=TextEntityAlignment.BOTTOM_CENTER)
# inclined beam at 30 deg
a=math.radians(30); L=4000
p0=(12000,0); p1=(12000+L*math.cos(a),L*math.sin(a))
msp.add_line(p0,p1,dxfattribs={'layer':'Stahl'})
msp.add_text('IPE 240 geneigt',height=150,rotation=30,dxfattribs={'layer':'Text'}).set_placement((13500,1000))
# opening with arc
msp.add_arc((9000,7500),900,0,180,dxfattribs={'layer':'Beton'})
msp.add_line((8100,7500),(9900,7500),dxfattribs={'layer':'Beton'})
msp.add_circle((15000,7500),600,dxfattribs={'layer':'Beton'})
# polyline with bulge (rounded corner)
msp.add_lwpolyline([(1000,6000,0,0,0),(4000,6000,0,0,0.414),(5000,7000,0,0,0),(5000,9000,0,0,0)],format='xyseb',dxfattribs={'layer':'Beton'})
# mtext
msp.add_mtext('Pos. 1: Stahlbetondecke d = 22 cm\\PC30/37, B500B\\Pexpo XC1', dxfattribs={'layer':'Text','char_height':180,'insert':(600,9600),'width':5000})
# dims
for (a_,b_,base) in [((0,0),(6000,0),-2000),((6000,0),(12000,0),-2000),((12000,0),(18000,0),-2000)]:
    d=msp.add_linear_dim(base=(0,base),p1=a_,p2=b_,dimstyle='EZDXF',override={'dimtxt':250,'dimasz':150,'dimexe':100,'dimexo':100},dxfattribs={'layer':'Bemassung'}); d.render()
d=msp.add_linear_dim(base=(-2500,0),p1=(0,0),p2=(0,10000),angle=90,dimstyle='EZDXF',override={'dimtxt':250,'dimasz':150},dxfattribs={'layer':'Bemassung'}); d.render()
d=msp.add_aligned_dim(p1=p0,p2=p1,distance=400,dimstyle='EZDXF',override={'dimtxt':200,'dimasz':120},dxfattribs={'layer':'Bemassung'}); d.render()
# hatch area
h=msp.add_hatch(color=256,dxfattribs={'layer':'Schraffur'}); h.set_pattern_fill('ANSI31',scale=20)
h.paths.add_polyline_path([(6500,5500),(11500,5500),(11500,6500),(6500,6500)],is_closed=True)
doc.saveas(sys.argv[1])
print('ok')
