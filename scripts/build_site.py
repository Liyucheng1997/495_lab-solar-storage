# Blender 5.0: blender -b --factory-startup --python-exit-code 1 -P scripts/build_site.py
"""Build a metre-scale PV garden, export Y-up glTF and save an editable studio scene.
All design coordinates (east, height, south) match src/three/world.js.
"""
import bpy, bmesh, numpy as np, random, sys
from math import sin, cos, pi, atan2, hypot, radians
from mathutils import Vector, Matrix
from pathlib import Path
from collections import defaultdict

root = Path(__file__).resolve().parents[1]
out = root / 'models'
out.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
bpy.context.preferences.filepaths.save_version = 0
rng = random.Random(495)
rand = rng.uniform
V = Vector
def xyz(p):
    return V((p[0], -p[2], p[1]))

mats = {}
def color(h):
    return tuple(((v / 255 + .055) / 1.055)**2.4 if v>10 else v/3294.6 for v in bytes.fromhex(h))+(1,)
def material(key,h,rough=.7,metal=0,emit=0):
    m = bpy.data.materials.new(key)
    mats[key] = m
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    m.diffuse_color = p.inputs['Base Color'].default_value = color(h)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if emit:
        p.inputs['Emission Color'].default_value = color(h)
        p.inputs['Emission Strength'].default_value = emit
    return key

white=material('Porcelain','f7f4e9',.48)
ivory=material('Limestone','dedbcb')
pave=material('Paving','c1c3ba')
slate=material('Basalt','637276')
roof=material('Zinc','393c40',.42,.51)
black=material('Graphite','1e2b34',.36,.26)
rubber=material('Rubber','141b24')
wood=material('Cedar','bd7542')
oak=material('Oak','8e6545')
bark=material('Walnut','514038')
silver=material('Aluminium','aebac2',.33,.58)
steel=material('Steel','889ca6',.4,.48)
glass=material('Windows','859197',.058,.84)
blue=material('Display','123047',.16,.22)
mint=material('Enamel','148d85',.4,.17)
copper=material('Copper','c06d35',.33,.54)
amber=material('Amber','ffb135')
red=material('Tail','d53521',.3,.15,.3)
light=material('Lantern','ffe2af',.3,0,.32)
screen=material('Screen','68f7dc',.26,0,.6)
pv=material('Silicon','ffffff',.145,.24)
grass=material('Meadow','ffffff')
leaves=[material('Foliage%02d'%i,c) for i,c in enumerate(
    ['245747','347654','559356','79ab50','a3bf51','c4d866','e7b248','eb8642'])]
for k in ['Inverter','Charger']+['SOC%d'%i for i in range(5)]:
    material(k,'24e4b7',.3,0,.6 if k not in ('SOC4','Charger') else 0)

def texture(key,rgb):
    h,w,_=rgb.shape
    im=bpy.data.images.new(key,w,h,alpha=False)
    buf=np.ones((h,w,4),dtype='f')
    buf[:,:,:3]=np.clip(rgb/255,0,1)
    im.pixels.foreach_set(buf.ravel())
    im.update()
    im.pack()
    mats[key].diffuse_color=color('85b16a' if key==grass else '1c427e')
    tree=mats[key].node_tree
    tex=tree.nodes.new('ShaderNodeTexImage')
    tex.image=im
    tree.nodes.active=tex
    tex.location=(-600,250)
    tree.links.new(tex.outputs[0],next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color'])

# CC0 photogrammetry maps. Physical tile widths in metres.
surfaces=out/'surfaces'
tile={}
def image_map(tree,name,channel='diff',pos=(-760,280)):
    img=bpy.data.images.load(str(surfaces/(name+'_'+channel+'_1k.jpg')),check_existing=True)
    if channel!='diff': img.colorspace_settings.name='Non-Color'
    if not img.packed_file: img.pack()
    node=tree.nodes.new('ShaderNodeTexImage')
    node.image=img
    node.location=pos
    return node

def finish(k,name,metres,bump=0,alpha=False):
    tile[k]=metres
    tree=mats[k].node_tree
    p=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
    diff=image_map(tree,name)
    tree.nodes.active=diff
    tree.links.new(diff.outputs[0],p.inputs['Base Color'])
    if bump:
        nor=image_map(tree,name,'nor_gl',(-760,-60))
        n=tree.nodes.new('ShaderNodeNormalMap')
        n.location=(-420,-100)
        n.inputs[0].default_value=bump
        tree.links.new(nor.outputs[0],n.inputs[1])
        tree.links.new(n.outputs[0],p.inputs['Normal'])
    if alpha:
        mask=image_map(tree,name,'alpha',(-760,-400))
        tree.links.new(mask.outputs[0],p.inputs['Alpha'])
    return k

render_wall=finish(material('Stucco','cdc6b4',.9),'white_plaster_02',3.3,.52)
stone=finish(material('Aggregate','8b8782',.96),'gravel_floor_03',3.6,.72)
road=finish(material('Asphalt','484440',.94),'asphalt_03',5.7)
finish(wood,'oak_wood_planks',2.45,.4)
finish(grass,'grass_ground',6.9,.45)
finish(pave,'brushed_concrete_03',2.1,.42)
acacia=finish(material('Canopy','637838',.82),'jacaranda_tree_leaves',1,alpha=True)
fir=finish(material('Pines','364b28',.88),'fir_tree_01_twig',1,alpha=True)
reed=finish(material('Understory','59602c',.85),'shrub_02',1,alpha=True)

# Module laminate: fine fingers, restrained blue-black cells and twin half strings.
v,u=np.mgrid[0:960,0:600]
a,b=abs(u%100-49.5),abs(v%48-23.5)
rgb=np.array([11,23,42])+((u/600+v/960)*5+np.sin((u+v*.54)/128)*3+np.cos(u//100*2+v//48)*3)[...,None]
rgb[v%4==0]+=7
rgb[(u%20==10)]+=45
rgb[(a>48.5)|(b>22.5)|(a+b>70)]=[86,94,105]
rgb[abs(v-480)<3]=[141,154,166]
texture(pv,rgb)
# Record footprint shading while laying out the site. Sample it on the lawn vertices.
footprints=[]
def contact(x,z,w,d,blur=.35,amount=.38):
    footprints.append((x,z,w,d,blur,amount))

# Combine repeated pieces per subsystem. Bevel small batches locally to keep broad faces flat.
batches=defaultdict(lambda:[[],[],[]])
groups={}
def group(name):
    global part
    part=name
    if name not in groups:
        groups[name]=bpy.data.collections.new(name)
        sc.collection.children.link(groups[name])
def geo(k,pts,faces,r=0,n=2,smooth=False):
    vs,fs,ms=batches[part,r,n,smooth]
    start=len(vs)
    vs.extend(pts)
    fs.extend([tuple(i+start for i in f) for f in faces])
    ms.extend([k]*len(faces))
def flush():
    for (name,r,n,smooth),(vs,fs,ms) in batches.items():
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(vs,[],fs)
        keys=list(dict.fromkeys(ms))
        for k in keys: mesh.materials.append(mats[k])
        mesh.polygons.foreach_set('material_index',np.array([keys.index(k) for k in ms],dtype='i'))
        bm=bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm,faces=[f for f in bm.faces if keys[f.material_index]!=pv])
        if r:
            bmesh.ops.bevel(bm,geom=list(bm.edges),offset=r,segments=n,affect='EDGES',clamp_overlap=True)
        for f in bm.faces: f.smooth=smooth
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        if set(keys).intersection(tile) or pv in keys:
            uv=mesh.uv_layers.new()
            for face in mesh.polygons:
                k=keys[face.material_index]
                if k not in tile and k!=pv: continue
                points=[mesh.vertices[i].co for i in face.vertices]
                axis=max(range(3),key=lambda j:abs(face.normal[j]))
                for i,p in zip(face.loop_indices,points):
                    if k==pv:
                        coord=((p.x-min(q.x for q in points))/1.08,(p.y-min(q.y for q in points))/(max(q.y for q in points)-min(q.y for q in points)))
                    else:
                        a,b=[j for j in range(3) if j!=axis]
                        if k==wood and axis!=2:a,b=b,a
                        coord=p[a]/tile[k],p[b]/tile[k]
                    uv.data[i].uv=coord
        ob=bpy.data.objects.new(name,mesh)
        groups[name].objects.link(ob)
    batches.clear()

def rings(k,loops,r=0,n=2,smooth=False):
    m=len(loops[0])
    faces=[tuple(reversed(range(m))),tuple(range((len(loops)-1)*m,len(loops)*m))]
    for j in range(len(loops)-1):
        for i in range(m):
            a=j*m+i
            b=j*m+(i+1)%m
            faces.append((a,b,b+m,a+m))
    geo(k,[p for loop in loops for p in loop],faces,r,n,smooth)
def box(k,x,y,z,w,h,d,r=0,tilt=0,yaw=0,n=2):
    rot=Matrix.Rotation(yaw,3,'Z') @ Matrix.Rotation(tilt,3,'X')
    p=xyz((x,y,z))
    rings(k,[[p+rot@V((a*w/2,b*d/2,c*h/2)) for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]] for c in (-1,1)],r,n)
def rod(k,a,b,r,t=None,n=10):
    p,q=xyz(a),xyz(b)
    rot=(q-p).to_track_quat('Z','Y').to_matrix()
    circle=[rot@V((cos(i*2*pi/n),sin(i*2*pi/n),0)) for i in range(n)]
    rings(k,[[o+v*s for v in circle] for o,s in [(p,r),(q,t or r)]])
def pole(k,x,z,y,h,r,t=None,n=12):
    rod(k,(x,y,z),(x,y+h,z),r,t,n)
def wire(k,points,r=.025):
    for p,q in zip(points,points[1:]): rod(k,p,q,r,n=7)
def anchor(name,p,tilt=0):
    ob=bpy.data.objects.new(name,None)
    groups[part].objects.link(ob)
    ob.empty_display_size=.15
    ob.location=xyz(p)
    ob.rotation_euler.x=tilt

group('01 | Site')
# Access lane, granite kerbs and a recessed stone bed around the arrays.
box(finish(material('Field','777f5b'),'grass_ground',6.9),0,-.128,0,320,.2,320)
box(road,0,.001,16.9,192,.066,6.6)
for z in [13.54,20.23]:
    for j in range(-32,33):
        x=j*1.22
        if z<15 and -11.2<x<-3:continue
        box(render_wall,x,.042,z,1.207,.143,.17,.009)
for i in range(-10,11):
    box(ivory,i*5,.043,17,2.1,.013,.079)
box(stone,7,-.018,7.53,9.34,.097,6.14)
for x in [2.28,11.72]:box(steel,x,.033,7.53,.042,.083,6.23)
for z in [4.42,10.64]:box(steel,7,.033,z,9.48,.083,.045)
for x,z,w,d in [(3.9,-2,8.35,3.8),(12.48,-5.7,5.6,4.92),(-7,-1,10,7.9),(-8.6,8.5,4.35,10.2)]:
    box(stone,x,-.021,z,w,.083,d)
    contact(x,z,w,d,.18,.47)
# Service trenches and covers
for x in [1.32,6.68]:
    box(steel,x,.036,-.289,.73,.067,.41,.026)
    for j in range(12):box(black,x-.286+j*.052,.071,-.289,.021,.009,.29)
for i in range(6):
    box(pave,7.97+.39*i,.035,-2-.139*i,.371,.086,1.07,.009)

group('02 | Stone paths')
def patio(x,z,w,d,n,m,h=.065):
    contact(x,z,w,d,.18,.32)
    box(slate,x,h*.3,z,w,h*.6,d)
    for i in range(n):
        for j in range(m):
            box(render_wall,x+w*((i+.5)/n-.5),h*.65,z+d*((j+.5)/m-.5),w/n-.013,h*.7,d/m-.013,.01)
patio(-8.6,8.38,4,10.46,4,10)
patio(3.9,-2,7.6,2.8,5,2,.14)
patio(12.5,-5.5,3.8,3,3,2,.14)
for i in range(11):
    z=5.48+i*.77
    box(render_wall,-4.32,.035,z,1.52,.07,.63,.025)
    contact(-4.32,z,1.52,.63,.1)
for i in range(10):
    box(render_wall,-3+i*1.35,.025,2.82,1.18,.05,.79,.016)
    contact(-3+i*1.35,2.82,1.18,.79,.1)
for x,z,w,d in [(-7,-1,9.2,7.4),(-7,3.36,9,1.75),(-8.6,7.4,1.9,4.4)]:
    contact(x,z,w,d,.65,.45)


group('03 | Solar house')
box(slate,-7,.22,-1,9.24,.44,7.23,.06)
box(render_wall,-7,2.25,-1,9,3.98,7,.035)
rings(render_wall,[[xyz((x,y,z)) for z,y in [(-4.5,4.15),(-1,6.6),(2.5,4.15)]] for x in (-11.5,-2.5)])
# Gable battens cut to the roof angle, shadow gap below the eaves.
for i in range(-23,24):
    z=-1+i*.141
    h=2.27-abs(i)*.094
    for side in (-1,1):
        box(wood,-7+side*4.529,4.19+h/2,z,.074,h,.132,.004)
box(black,-7,4.07,-1,9.25,.17,7.25)
# Full-height curtain wall and warm slatted entrance.
def window(x,z,w,h,y,angle=0,count=3):
    def trim(k,u,v,t,a,b,c,r=0):
        box(k,x+u*cos(angle)+t*sin(angle),y+v,z-u*sin(angle)+t*cos(angle),a,b,c,r,yaw=angle)
    trim(black,0,0,.03,w+.24,h+.24,.16,.025)
    trim(glass,0,0,.12,w,h,.03)
    for i in range(count+1):
        trim(black,w*(i/count-.5),0,.159,.068,h+.12,.08)
    trim(black,0,h*.23,.16,w,.06,.085)
    trim(white,0,-h/2-.155,.12,w+.4,.12,.32,.022)
window(-8.97,2.5,4.13,2.45,1.81,count=4)
window(-2.5,.87,2.28,2.47,1.8,pi/2)
window(-2.5,-3.39,1.24,2.47,1.8,pi/2,2)
window(-11.5,-1,4.9,2.4,1.81,-pi/2,5)
for x in [-9.7,-6.8,-4.1]: window(x,-4.5,2.1,1.83,2.1,pi,2)
box(wood,-4.68,2.14,2.55,3.95,3.63,.13)
for i in range(34):
    x=-6.59+i*.114
    box(wood,x,2.14,2.66,.076,3.63,.12,.009)
box(black,-4.32,1.75,2.74,1.68,2.74,.17,.025)
box(wood,-4.41,1.72,2.84,1.28,2.62,.06)
box(glass,-3.64,1.72,2.84,.18,2.62,.06)
box(black,-4.84,1.62,2.93,.066,.83,.09,.019)
for x in [-5.59,-3.08]:
    box(black,x,2.33,2.78,.2,.56,.18,.04)
    box(light,x,2.33,2.88,.123,.42,.045,.02)
box(roof,-6.98,3.56,3.27,9.58,.22,1.85,.04)
box(oak,-6.98,3.41,3.24,9.4,.09,1.65,.018)
for x in [-11.4,-6.47,-2.73]:
    box(black,x,1.91,3.86,.13,3.13,.14,.012)
box(slate,-7,.19,3.38,9.35,.38,1.92,.045)
for i in range(11):box(wood,-7,.395,2.53+i*.17,9.4,.09,.159,.01)
for i in range(2):box(render_wall,-4.32,.08+i*.135,4.83-i*.32,2.3,.16,.49,.024)
box(white,-2.4,1.52,-2,.26,.81,.65,.045)
box(slate,-2.26,1.62,-2,.04,.22,.38)
for z in [2.4,-4.4]:
    for x in [-11.56,-2.44]:
        pole(roof,x,z,.05,4.05,.062)
        rod(roof,(x,3.84,z),(x,4,z+(.56 if z>0 else -.56)),.063)
# Porch seating, divided glazing and downpipe straps.
for x in [-10.45,-8.04]:
    for z in [3.04,3.54]:
        box(black,x,.667,z,.054,.467,.059)
for j in range(5):box(wood,-9.24,.91,3.03+.132*j,2.77,.062,.121,.011)
for j in range(4):box(wood,-9.24,1.06+j*.119,2.957,2.77,.111,.056,.011)
for x in [-10.45,-8.04]:box(black,x,1.098,2.917,.049,.79,.054)
for x in [-11.56,-2.44]:
    for h in [.76,2,3.21]:
        for z in [2.4,-4.4]:pole(steel,x,z,h,.046,.078)
for x,z in [(-7.203,3.34),(-3.336,3.34)]:
    pole(slate,x,z,.442,.452,.173,.257,24)
    pole(bark,x,z,.895,.014,.245,n=24)
    for i in range(42):
        a=i*2.4
        rod(leaves[1+i%3],(x,.894,z),(x+sin(a)*.335,1.156+.29*sin(i*.36)**2,z+cos(a)*.335),.037,.002,5)
pitch=atan2(2.6,3.9)
length=hypot(2.6,3.9)
for sign in [1,-1]:
    a=sign*pitch
    z=-1+sign*1.95
    box(roof,-7,5.36,z,10.03,.22,length+.14,.034,a)
    for i in range(21):
        box(black,-11.8+.48*i,5.48,z+.08*sign,.048,.067,length+.12,0,a)
    for x in [-12,-2]:
        box(silver,x,5.35,z,.084,.29,length+.14,.018,a)
    box(black,-7,3.97,-1+sign*3.99,10.15,.22,.21,.048)
box(black,-7,6.72,-1,10.18,.19,.33,.06)
# Flue with flashing, visor and cowl.
box(slate,-10.65,6,-2.65,.69,2.55,.7,.047)
box(black,-10.65,7.3,-2.65,.84,.12,.81,.034)
pole(steel,-10.65,-2.65,7.33,.4,.21)
pole(black,-10.65,-2.65,7.68,.11,.31,.215)

def rack(name,x,y,z,angle,rows):
    group(name)
    def pos(dx,h,t):
        return x+dx,y+h*cos(angle)-t*sin(angle),z+t*cos(angle)+h*sin(angle)
    def block(k,dx,h,t,w,b,d,r=0):
        box(k,*pos(dx,h,t),w,b,d,r,angle)
    for row in range(rows):
        t=(row-(rows-1)/2)*1.79
        for c in range(7):
            dx=(c-3)*1.16
            block(silver,dx,0,t,1.13,.066,1.72,.012)
            block(black,dx,.034,t,1.104,.01,1.695)
            pts=[xyz(pos(dx+i*.54,.042,t-j*.835)) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
            geo(pv,pts,[(0,1,2,3)])
            anchor('Module_%s_%s_%s'%(name[:2],row,c),pos(dx,.047,t),angle)
            block(black,dx,-.055,t,.23,.09,.18)
        for side in (-.54,.54):
            block(steel,0,-.095,t+side,8.35,.12,.085)
            for i in range(8):
                block(silver,(i-3.5)*1.16,.038,t+side,.056,.02,.075)
    if rows==2: return
    for i in range(6):
        x0=(i-3)*1.16
        wire(rubber,[pos(x0+1.16*t,-.11-.86*t*(1-t),.03) for t in (j/10 for j in range(11))],.012)
    for dx in [-3.34,3.34]:
        wire(black,[pos(dx,-.22,.42),pos(dx,-.23,.61),(x+dx,.23,z+.42)],.017)
    for dx in [-3.34,0,3.34]:
        block(steel,dx,-.195,0,.095,.105,1.52)
        for dz in [-.61,.61]:
            xx,yy,zz=pos(dx,-.22,dz)
            contact(xx,zz,.42,.46,.24)
            box(pave,xx,.119,zz,.42,.238,.46,.036)
            box(steel,xx,.24,zz,.285,.063,.34,.008)
            box(slate,xx,yy/2+.1,zz,.097,yy-.2,.096)
            rod(steel,(xx,.38,zz),pos(dx,-.24,0),.037)
            for i in (-1,1):pole(black,xx+i*.094,zz,.267,.04,.024,n=6)
    contact(x,z,7.94,.97,.56,.36)
rack('04 | Rooftop',-7,5.63,1.12,pitch,2)
rack('05 | South array',7,1.42,9.6,pi/6,1)
rack('06 | North array',7,1.42,5.4,pi/6,1)

group('07 | Power conversion')
cabinet=material('Powder coat','c8c9c6',.34,.16)
screenmetal=material('Anodized','65727b',.31,.55)
# Louvered service wall, gland plates and two cable channels.
for x in [.31,2.1,4,5.9,7.53]:
    box(roof,x,1.4,-3.23,.084,2.6,.105,.008)
    box(steel,x,.166,-3.23,.21,.08,.28,.009)
for i in range(24):
    box(wood,3.92,.31+i*.1,-3.28,7.3,.078,.052,.006)
for y in [.49,1.78]:box(steel,3.95,y,-3.1,7.19,.132,.095,.013)
box(roof,3.93,2.695,-3.09,7.58,.074,.67,.011,tilt=.063)
for x in [1.4,3.45,4.75,6.7]:
    box(pave,x,.198,-2,1.14,.11,.89,.009)
    box(black,x,.258,-2,.99,.085,.77,.007)
    for dx in [-.29,.29]:
        wire(steel,[(x+dx,.51,-2.14),(x+dx,.51,-2.93),(x+dx,.61,-3.1)],.036)
for x in [1.1,1.7]:box(screenmetal,x,.91,-2.13,.08,1.41,.08)
box(slate,1.4,1.39,-2.07,1.02,1.26,.46,.046)
box(cabinet,1.4,1.4,-1.92,1.063,1.31,.46,.07,n=4)
box(black,1.4,1.55,-1.687,.516,.306,.026,.012)
box(blue,1.4,1.58,-1.67,.411,.167,.016,.006)
box('Inverter',1.4,1.278,-1.683,.327,.024,.021,.006)
for i in range(4):box(steel,1.29+i*.073,1.45,-1.667,.046,.023,.012)
for i in range(15):
    box(screen,1.26+i*.02,1.58+.039*sin(i*.58),-1.656,.018,.016,.007)
for i in range(12):
    for x in [.87,1.93]:
        box(screenmetal,x,1.027+i*.057,-2.05,.048,.019,.37)
for i in range(7):
    x=1.07+i*.11
    pole(black,x,-1.93,.658,.103,.034)
    wire(copper if i==0 else rubber,[(x,.68,-1.93),(x,.48,-1.93),(x,.342,-2.14),(x,.255,-2.14)],.015)
for x in [3.45,4.75]:
    box(screenmetal,x,1.18,-2,1.097,1.846,.793,.02)
    box(cabinet,x,1.18,-1.967,1.122,1.817,.807,.029)
    box(roof,x,1.178,-1.549,1.026,1.722,.041,.018)
    box(cabinet,x,1.178,-1.52,1.005,1.707,.039,.018)
    box(black,x+.375,1.18,-1.488,.058,.259,.027,.009)
    box(silver,x+.381,1.18,-1.468,.031,.18,.022,.006)
    for j in range(10):
        for s in [-1,1]:
            box(screenmetal,x+s*.563,.54+j*.035,-1.98,.024,.016,.51)
            box(slate,x+s*.181,.499+j*.032,-1.495,.296,.013,.012)
    box(blue,x-.19,1.74,-1.492,.47,.16,.02,.008)
    for i in range(5):box('SOC%d'%i,x-.346+i*.078,1.74,-1.475,.056,.073,.011,.003)
    for y in [.52,1.19,1.92]:box(steel,x-.511,y,-1.479,.026,.088,.022)
    box(cabinet,x,2.125,-2,1.16,.077,.862,.015)
    box(amber,x+.297,1.84,-1.495,.117,.088,.012)
    for j in range(4):box(black,x+.293,1.818+j*.014,-1.484,.075,.006,.007)
box(steel,6.7,.81,-2,.11,1.3,.13,.012)
box(cabinet,6.7,1.43,-2,.733,.962,.46,.025)
box(black,6.7,1.6,-1.758,.497,.315,.04,.018)
box(steel,6.7,1.61,-1.73,.377,.145,.021)
for i in range(6):box(black,6.56+i*.054,1.61,-1.716,.025,.073,.013)
for x in [6.57,6.83]:box(slate,x,1.23,-1.755,.076,.065,.037,.012)
box(roof,6.7,1.95,-2,.835,.068,.59,.017)
group('08 | Distribution')
tank=material('Transformer','517e80',.46,.25)
box(roof,12.5,.32,-5.5,2.63,.35,1.91,.068)
box(tank,12.5,1.12,-5.5,2.11,1.46,1.49,.093)
for i in range(14):
    box(tank,11.52+i*.15,1.1,-5.5,.062,1.19,1.96,.022)
for x in [11.36,13.64]:
    for i in range(9):box(tank,x,1.1,-6.1+i*.15,.35,1.2,.06,.019)
box(tank,12.5,1.88,-5.5,2.61,.15,2.03,.045)
for x in [11.67,13.33]:
    pole(steel,x,-6.14,1.899,.23,.106)
    pole(black,x,-6.14,2.129,.048,.161)
for i in range(10):
    pole(steel,11.44+i*.235,-4.594,1.943,.04,.034,n=6)
def insulator(x,y,z):
    pole(black,x,z,y,.51,.068)
    for i in range(4):pole(ivory,x,z,y+.05+i*.1,.085,.154,.095)
    pole(copper,x,z,y+.46,.093,.083)
def span(a,b,sag):
    def at(t):
        p=V(a).lerp(V(b),t)
        p.y-=4*t*(1-t)*sag
        return p
    wire(rubber,[at(i/16) for i in range(17)],.026)
for j in range(3):
    x=9.4+4.38*j
    z=-8.17-j*.49
    h=6.8+j*.2
    pole(pave,x,z,0,h,.195,.114,16)
    pole(roof,x,z,0,.73,.239,.21)
    for i in range(3):pole(amber,x,z,.76+i*.24,.12,.191)
    contact(x,z,.53,.53)
    for sign in (-1,1):
        box(steel,x+sign*.12,h-.07,z,.13,.17,2.72,.018)
        rod(steel,(x,h-1.14,z),(x,h-.15,z+sign*1.01),.05)
    for i in range(3):
        a=(x,h+.52,z+(i-1)*1.08)
        insulator(x,h,z+(i-1)*1.08)
        if j==0:
            b=(11.82+i*.68,2.49,-5.5)
            insulator(b[0],1.96,-5.5)
            anchor('Transformer%d'%i,b)
        else:
            b=(x-4.38,a[1]-.2,a[2]+.49)
        span(b,a,.18 if j==0 else .32)
        anchor('Pole%d_%d'%(j,i),a)


# Utility enclosure wrapping the switchyard, plus a gated maintenance aisle.
for x in [9.78,11.44,13.43,15.11]:
    for z in [-3.02,-7.42]:box(screenmetal,x,.877,z,.068,1.75,.072)
for z in [-3.02,-7.42]:
    for h in [.14,1.62]:box(screenmetal,12.445,h,z,5.337,.035,.038)
    for i in range(47):
        box(steel,9.78+i*.116,.88,z,.015,1.49,.018)
    for i in range(10):
        box(steel,12.45,.209+i*.147,z,5.29,.009,.009)
for x in [9.78,15.11]:
    for y in [.14,1.62]:box(screenmetal,x,y,-5.22,.04,.04,4.4)
    for i in range(37):box(steel,x,.88,-7.4+i*.12,.016,1.49,.014)
box(amber,11.92,1.31,-2.988,.46,.34,.018)
wire(black,[(11.96,1.437,-2.97),(11.83,1.29,-2.97),(11.98,1.29,-2.97),(11.88,1.18,-2.97)],.018)
# Feeders continue toward the road instead of ending in midair.
for j in range(1,5):
    x,z=18.16+14*j,-9.15-2.06*j
    pole(pave,x,z,0,7.2,.19,.104)
    box(steel,x,7.11,z,.13,.16,2.7)
    for i in range(3):
        zz=z+(i-1)*1.08
        insulator(x,7.2,zz)
        span((x-14,7.72,zz+2.06),(x,7.72,zz),.77)

group('09 | Electric vehicle')
paint=material('Pearl','7d8b98',.19,.47)
tint=material('Tint','30373b',.087,.79)
cx,cz=-8.6,7.4
def hull(k,sections,profile,r):
    rings(k,[[xyz((cx+w*i,y+h*j,cz+z)) for i,j in profile] for z,w,y,h in sections],r,4,True)
hull(paint,[(-2.27,.81,.39,.61),(-2.1,.954,.34,.78),(-1.45,.99,.33,.79),
            (.64,.986,.33,.685),(1.6,1.005,.34,.61),(2.14,.91,.36,.48),(2.3,.73,.4,.32)],
    [(-.93,0),(.93,0),(1,.34),(1,.75),(.798,.987),(0,1.022),(-.798,.987),(-1,.75),(-1,.34)],.064)
cab=[(-1.92,.8,1.05,.053),(-1.27,.895,1.05,.348),(-.73,.901,1.034,.5),(.21,.89,.967,.564),
     (.56,.863,.947,.46),(1.21,.803,.919,.077)]
hull(tint,cab,[(-1,0),(1,0),(.845,.84),(.69,1),(-.69,1),(-.845,.84)],.034)
for s in [-1,1]:
    wire(paint,[(cx+s*w*.812,y+h*.91,cz+z) for z,w,y,h in cab],.046)
    rod(black,(cx+s*.894,1.01,cz-.31),(cx+s*.737,1.498,cz-.31),.058)
    box(black,cx+s*.954,.39,cz,.087,.134,2.1,.034)
    for z in [-.96,.14]:box(black,cx+s*.99,.88,cz+z,.031,.05,.22,.014)
    box(paint,cx+s*1.024,1.093,cz+.61,.234,.142,.209,.063,n=3)
    for z in [cz-1.42,cz+1.43]:
        def wheel(k,off,width,r,n=32):
            rod(k,(cx+s*off,.464,z),(cx+s*(off+width),.464,z),r,n=n)
        wheel(rubber,.805,.237,.4)
        wheel(screenmetal,1.042,.016,.265)
        wheel(black,1.058,.01,.238)
        wheel(black,1.073,.022,.073)
        for j in range(10):
            a=j*pi/5
            rod(screenmetal,(cx+s*1.073,.464,z),(cx+s*1.073,.464+.246*cos(a),z+.246*sin(a)),.022,.032,6)
    box(blue,cx+s*.615,.733,cz+2.181,.483,.131,.086,.036,yaw=s*.61)
    box(light,cx+s*.616,.75,cz+2.225,.427,.051,.056,.02,yaw=s*.61)
    # Curved wheel mouldings, side glass edging and vertical door reveals.
    for z in [cz-1.42,cz+1.43]:
        wire(rubber,[(cx+s*.989,.456+.424*sin(j*pi/24),z+.434*cos(j*pi/24)) for j in range(25)],.037)
    wire(black,[(cx+s*.984,.44,cz-.28),(cx+s*.987,.797,cz-.299),(cx+s*.943,1.018,cz-.291)],.009)
    wire(silver,[(cx+s*w,y+.011,cz+z) for z,w,y,h in cab],.014)
    wire(black,[(cx+s*.621,.721,cz+2.25),(cx+s*.839,.739,cz+2.09),(cx+s*.909,.79,cz+1.828)],.044)
    wire(white,[(cx+s*.51,.751,cz+2.275),(cx+s*.833,.77,cz+2.108),(cx+s*.908,.811,cz+1.821)],.017)
    box(black,cx+s*.706,.513,cz+2.22,.119,.161,.044,.019,yaw=s*.56)
box(tint,cx,1.542,cz-.265,1.321,.027,.91,.013)
box(black,cx,.487,cz+2.279,1.22,.16,.1,.047)
box(ivory,cx,.574,cz+2.343,.478,.144,.019,.009)
for i in range(7):box(rubber,cx-.18+i*.06,.578,cz+2.356,.033,.062,.012)
box(red,cx,.887,cz-2.27,1.56,.102,.056,.024)
box(black,cx,.38,cz-2.262,1.42,.09,.075,.025)
# Charger and suspended cable.
box(slate,-6.3,.116,5.6,.66,.23,.55,.047)
box(white,-6.3,.96,5.6,.46,1.54,.34,.085,n=4)
box(blue,-6.3,1.31,5.761,.346,.66,.082,.041)
box('Charger',-6.3,1.47,5.808,.254,.078,.02,.009)
wire(rubber,[(-6.48-1.16*t,1.09-.29*t-2.18*t*(1-t),5.66+.87*t) for t in (i/20 for i in range(21))],.041)
rod(black,(-7.45,.72,6.41),(-7.64,.8,6.53),.086)
group('10 | Garden lights')
pole(roof,-.6,3.6,.01,3.49,.083,.051)
rod(roof,(-.6,3.45,3.6),(-.6,3.45,4.34),.049)
box(black,-.6,3.45,4.35,.34,.128,.64,.057)
box(light,-.6,3.369,4.35,.28,.05,.54,.022)
for x,z in [(-10.93,5),(-10.93,10),(-5.6,10),(-3.03,7),(-3.03,11.3),(1,-.28),(7.2,-.28),(11.95,5.4),(11.95,9.6)]:
    pole(black,x,z,0,.61,.087)
    pole(light,x,z,.61,.172,.081)
    pole(black,x,z,.782,.048,.095)
# Border fence
group('11 | Boundary')
def fence(x,z,dx,dz,count):
    for i in range(count+1):
        a,b=x+dx*i,z+dz*i
        box(black,a,.64,b,.14,1.28,.14,.017)
        if i<count:
            for j in range(5):box(wood,a+dx/2,.27+j*.209,b+dz/2,abs(dx) or .075,.162,abs(dz) or .075)
fence(-13,-10,2,0,10)
fence(-15,-8,0,2,9)
fence(17,-6,0,2,8)
# Clusters of irregular ellipsoids on bifurcating stems.
group('12 | Planting')
def ico(level):
    bm=bmesh.new()
    bmesh.ops.create_icosphere(bm,subdivisions=level,radius=1)
    bm.verts.index_update()
    data=([v.co.copy() for v in bm.verts],[[v.index for v in f.verts] for f in bm.faces])
    bm.free()
    return data
spheres=[ico(i) for i in (1,2,3)]
# Continuous masonry return behind the power yard and edging along the planting beds.
box(render_wall,12.4,.74,-11.19,11.4,1.51,.205,.014)
box(slate,12.4,1.532,-11.19,11.55,.084,.269,.008)
for i in range(6):box(render_wall,6.82+i*2.235,.827,-11.19,.281,1.67,.31,.016)
for x,z,n in [(-11.04,5.1,8),(-2.39,5.7,7),(12.48,5,8)]:
    for j in range(n):box(pave,x,.039,z+j*.97,.074,.145,.948,.006)
# Layered, linked canopies. Each spray follows a branch, with a second angled
# plane along the spine to preserve volume from both street and rooftop views.
def spray(sheets,o,d,w,roll,kind,shade):
    spine=d.normalized()
    side=spine.cross(V((0,0,1))).normalized()
    if side.length<.05:side=V((1,0,0))
    side=Matrix.Rotation(roll,3,spine)@side*w*.5
    if kind==acacia:
        uv=[(.162,.978),(.162,.54),(.986,.54),(.986,.978)]
        # Quad covers only the upper spray of the atlas.
    elif kind==fir:uv=[(.296,.21),(.633,.21),(.633,.613),(.296,.613)]
    else:uv=[(.323,.04),(.472,.04),(.472,.934),(.323,.934)]
    sheets.append(([o-side,o+side,o+d+side,o+d-side],uv,shade))

def foliage(sheets,k):
    mesh=bpy.data.meshes.new(part+' leaves')
    mesh.from_pydata([p for pts,_,_ in sheets for p in pts],[],[tuple(range(i*4,i*4+4)) for i in range(len(sheets))])
    mesh.materials.append(mats[k])
    tex=mesh.uv_layers.new()
    tex.data.foreach_set('uv',np.asarray([uv for _,uv,_ in sheets],dtype='f').ravel())
    attr=mesh.color_attributes.new(name='Leaf tone',type='BYTE_COLOR',domain='POINT')
    attr.data.foreach_set('color',np.asarray([(f*l*.86,f*l,f*l*.89,1) for _,_,f in sheets for l in (.56,.56,1,1)],dtype='f').ravel())
    mesh.update()
    ob=bpy.data.objects.new(part+' leaves',mesh)
    groups[part].objects.link(ob)

def limb(p,q,r,t):
    rod(bark,(p.x,p.z,-p.y),(q.x,q.z,-q.y),r,t,6)

def species(name,kind,branches):
    group(name)
    sheets=[]
    pine=kind==fir
    h=10 if pine else 7
    lean=rand(-.43,.43)
    def trunk(t):return V((lean*t*t,.14*sin(6*t),h*t))
    for j in range(10):
        limb(trunk(j/10),trunk((j+1)/10),.16*(1-.094*j),.16*(1-.094*(j+1)))
    for i in range(branches):
        t=.19+i*.788/branches
        a=i*2.4+rand(-.45,.45)
        axis=V((cos(a),sin(a),0))
        left=V((-sin(a),cos(a),0))
        length=rand(.77,1.22)*((1-t)*2.71+.14 if pine else (1-t)**.5*2.97)
        start=trunk(t)
        mid=start+axis*length*.53+V((0,0,rand(-.28,.08) if pine else rand(.62,1.25)*(1-t)))
        end=mid+axis*length*.47+left*rand(-.26,.26)+V((0,0,.24 if pine else rand(.29,1.23)*(1-t)+.21))
        limb(start,mid,.037 if pine else .065,.025)
        limb(mid,end,.027,.009)
        for j in range(7 if pine else 10):
            f=(j+1)/10
            root=start.lerp(mid,2*f) if f<.5 else mid.lerp(end,2*f-1)
            offset=left*((-1)**j)*rand(.23,.91)+axis*rand(.12,.52)
            offset.z=rand(-.32,.19) if pine else rand(.05,.71)
            tip=root+offset*(.24+.84*(1-t) if pine else (.53+1-t))
            if not pine and j%2==0:limb(root,tip,.019,.005)
            for b in range(3 if pine or branches<20 else 5):
                ang=a+rand(-1.85,1.85)
                d=V((cos(ang),sin(ang),rand(-.33,.46) if pine else rand(-.18,1.08)))
                d.normalize()
                d*=rand(.72,1.21)*((1.29-t*.84) if pine else .94)
                origin=root.lerp(tip,rand(.06,.68) if pine else rand(.28,.99))
                shade=rand(.65,1.1)*(.51+.49*t)
                spray(sheets,origin,d,d.length*(.91 if pine else .55),rand(-1.35,1.35),kind,shade)
    flush()
    foliage(sheets,kind)
    return list(groups[name].objects)

def tussock():
    group('15 | Sedge')
    sheets=[]
    for j in range(56):
        a=j*2.4
        o=V((cos(a)*.11,sin(a)*.11,-.025))
        d=o*rand(.5,4.7)
        d.z=rand(.28,.71)
        spray(sheets,o,d,rand(.067,.126),rand(-1.3,1.3),reed,rand(.67,1.17))
    foliage(sheets,reed)
    return list(groups[part].objects)

def scatter(prototype,layout):
    for i,(x,z,height,aspect) in enumerate(layout):
        rotation=rand(0,6.28)
        for orig in prototype:
            ob=orig if i==0 else bpy.data.objects.new(orig.name,orig.data)
            if i:orig.users_collection[0].objects.link(ob)
            ob.location=xyz((x,-.045,z))
            ob.scale=(aspect,aspect,height)
            ob.rotation_euler.z=rotation
        if abs(x)<17 and abs(z)<13 and height>.07:contact(x,z,aspect*.65,aspect*.65,aspect*.73,.31)

def planting():
    broad=species('12 | Albizia',acacia,31)
    pine=species('13 | Fir',fir,66)
    scrub=species('14 | Thicket',acacia,14)
    clump=tussock()
    trees=[(-13.5,4.7,.96,.8),(-13,-6.8,1.22,1),(-6.3,-8.25,1.05,.86),
           (2.1,-8.2,1.08,1.1),(16.42,3.54,.67,.67),(-15,11.8,.72,.56)]
    trees+=[(rand(-34,30),rand(-24,-15),rand(1.05,1.76),rand(1.12,1.82)) for i in range(12)]
    trees+=[(s*rand(20,25),rand(-16,11),rand(1.15,1.7),rand(1,1.55)) for s in (-1,1) for i in range(5)]
    trees.extend([(2,-21,1.55,1.75),(6,-19,1.35,1.3),(9,-16,1.27,1.54),(17,-19,1.35,1.35),(26,-13,1.24,1.5)])
    scatter(broad,trees)
    woods=[(-13.95,-1,.86,.8),(-1.6,-8.7,.89,.83),(16.2,8.5,.4,.47),(5.6,-8.9,.65,.76)]
    for i in range(48):
        a=i*2.4
        r=rand(53,68)
        x,z=r*cos(a),r*sin(a)
        if 11<z<23:z+=14
        woods.append((x,z,rand(.83,1.35),rand(1.46,2)))
    scatter(pine,woods)
    shrubs=[]
    grasses=[]
    for x,z,dx,dz,count in [(-14,-9,1.18,0,19),(-14.3,-6,0,1.11,16),(-11.82,5.4,0,.98,8),
                              (-1.6,6,0,.91,7),(13.28,5.5,0,1.04,7),(.41,-4.95,1.22,0,7),
                              (16,-6.83,0,1.15,17),(-12,-13,1.48,0,23)]:
        for i in range(count):
            u,v=x+dx*i+rand(-.2,.2),z+dz*i+rand(-.21,.21)
            shrubs.append((u,v,rand(.077,.198),rand(.148,.32)))
            for j in range(2):
                size=rand(.43,1.12)
                grasses.append((u+rand(-.82,.82),v+rand(-.62,.62),size,size))
    for i in range(20):
        grasses.append((rand(2,12),rand(11.82,12.58),rand(.29,.64),rand(.54,1)))
    scatter(scrub,shrubs)
    scatter(clump,grasses)

def lawn():
    # Denser geometry only where contact shadows matter.
    group('01 | Turf')
    z,x=np.mgrid[13.6:-11:154j,-16:18:213j]
    tone=np.ones_like(z)
    for u,v,w,d,r,amt in footprints:
        dx=np.maximum(abs(x-u)-w/2,0)
        dz=np.maximum(abs(z-v)-d/2,0)
        tone*=1-amt*np.exp(-(dx**2+dz**2)/(r*r))
    tone=np.maximum(tone,.42)
    tone*=.95+.045*np.cos(x*3.1)+.09*np.sin(.43*z+x*.27)+.05*np.cos(.87*x+1.23*z)
    mesh=bpy.data.meshes.new('Turf')
    w=x.shape[1]
    mesh.from_pydata(list(zip(x.ravel(),-z.ravel(),np.zeros(z.size))),[],
                     [(j,j+1,j+1+w,j+w) for j in range(x.size-w) if j%w!=w-1])
    mesh.materials.append(mats[grass])
    uv=mesh.uv_layers.new()
    for loop in mesh.loops:
        p=mesh.vertices[loop.vertex_index].co
        uv.data[loop.index].uv=(p.x/6.9,p.y/6.9)
    tint=mesh.color_attributes.new(name='Grass variation',type='BYTE_COLOR',domain='POINT')
    for j,k in enumerate(tone.ravel()):tint.data[j].color=(.54*k,k,.73*k,1)
    mesh.update()
    groups[part].objects.link(bpy.data.objects.new('Turf',mesh))

flush()
def bake_occlusion():
    """Short-range ambient occlusion for the web model. Keep the Cycles materials unbaked."""
    from mathutils.bvhtree import BVHTree
    meshes=[ob.data for ob in sc.objects if ob.type=='MESH']
    pts,faces=[],[]
    for mesh in meshes:
        start=len(pts)
        pts.extend(v.co.copy() for v in mesh.vertices)
        faces.extend([tuple(i+start for i in f.vertices) for f in mesh.polygons])
    tree=BVHTree.FromPolygons(pts,faces)
    # A cosine-weighted hemisphere, oriented by the shared vertex normal.
    samples=18
    dirs=[]
    for i in range(samples):
        t=(i+.5)/samples
        dirs.append(V((t**.5*cos(2.4*i),t**.5*sin(2.4*i),(1-t)**.5)))
    for mesh in meshes:
        if mesh.name.startswith(('01','11')) or mats[pv] in list(mesh.materials):continue
        ao=mesh.color_attributes.new(name='Occlusion',type='BYTE_COLOR',domain='POINT')
        for v in mesh.vertices:
            norm=v.normal
            rot=norm.to_track_quat('Z','Y').to_matrix()
            p=v.co+norm*.008
            occ=0
            for d in dirs:
                dist=tree.ray_cast(p,rot@d,1.22)[3]
                if dist is not None:occ+=1-dist/1.22
            k=1-(.72 if mesh.name.startswith('12') else .49)*occ/samples
            ao.data[v.index].color=(k,k,k,1)
    return meshes

def export(file):
    import subprocess,tempfile
    with tempfile.TemporaryDirectory() as tmp:
        raw=str(Path(tmp)/file)
        bpy.ops.export_scene.gltf(filepath=raw,export_format='GLB',export_cameras=False,
                                  export_lights=False,export_animations=False,export_yup=True,
                                  export_vertex_color='ACTIVE',use_active_scene=True,
                                  export_image_format='WEBP',export_image_quality=83)
        # Keep names for live LEDs and ray targets. 16-bit positions retain the fine conductors.
        subprocess.run(['node',str(root/'node_modules/gltfpack/cli.js'),'-i',raw,'-o',str(out/file),
                        '-cc','-ce','ext','-vp','16','-kn','-km'],check=True)

if '--draft' not in sys.argv:bake_occlusion()
planting()
lawn()
if '--draft' not in sys.argv:export('garden.glb')
# Adjust the road and verge separately from the lighting.
for surface,tone in [(road,(.34,.53,.74,1)),('Field',(.51,.81,.62,1)),(wood,(.62,.57,.52,1))]:
    tree=mats[surface].node_tree
    node=tree.nodes.new('ShaderNodeMixRGB')
    node.location=(-378,239)
    node.blend_type='MULTIPLY'
    node.inputs[0].default_value=1
    node.inputs[2].default_value=tone
    tree.links.new(next(n for n in tree.nodes if n.type=='TEX_IMAGE' and 'diff' in n.image.name).outputs[0],node.inputs[1])
    tree.links.new(node.outputs[0],next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color'])
# Model grass blades for the close-range Cycles cameras without inflating the web model.
group('Studio')
detail_rng=random.Random(920)
def lawn_tufts(x0,x1,z0,z1,count):
    verts,faces=[],[]
    for _ in range(count):
        x,z=detail_rng.uniform(x0,x1),detail_rng.uniform(z0,z1)
        h=detail_rng.uniform(.025,.076)
        for i in range(5):
            phi=detail_rng.random()*2*pi
            dx,dz=.028*sin(phi),.028*cos(phi)
            n=len(verts)
            verts.extend([xyz((x+dx,-.004,z+dz)),xyz((x+dx+dz*.23,-.004,z+dz-dx*.23)),
                          xyz((x+dx*2.08,h*detail_rng.uniform(.68,1.25),z+dz*2.08))])
            faces.append((n,n+1,n+2))
    mesh=bpy.data.meshes.new('Fescue')
    mesh.from_pydata(verts,[],faces)
    mesh.materials.append(mats[blade])
    mesh.update()
    groups[part].objects.link(bpy.data.objects.new('Fescue',mesh))
blade=material('Fescue','535e2c',.85)
for area in [(-6.42,-5.17,5.24,13.54),(-3.48,2.23,4.14,13.54),(2.24,12,10.75,13.49),
             (11.8,15.36,3.79,13.53),(-1.88,9.33,.17,2.18),(-14,-10.9,4.6,13.47)]:
    lawn_tufts(*area,int((area[1]-area[0])*(area[3]-area[2])*114))
# Tint lawn and leaf clusters with per-vertex shading, already read as COLOR_0 on the web.
for k,channel in [(grass,'Grass variation'),(acacia,'Leaf tone'),(fir,'Leaf tone'),(reed,'Leaf tone')]:
    tree=mats[k].node_tree
    col=tree.nodes.new('ShaderNodeVertexColor')
    col.layer_name=channel
    col.location=(-750,530)
    mix=tree.nodes.new('ShaderNodeMixRGB')
    mix.location=(-350,370)
    mix.blend_type='MULTIPLY'
    mix.inputs[0].default_value=1
    tree.links.new(next(n for n in tree.nodes if n.type=='TEX_IMAGE' and 'diff' in n.image.name).outputs[0],mix.inputs[1])
    tree.links.new(col.outputs[0],mix.inputs[2])
    shader=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
    tree.links.new(mix.outputs[0],shader.inputs['Base Color'])


group('Studio')
def studio(kind,data,p,target):
    ob=bpy.data.objects.new(kind,data)
    groups[part].objects.link(ob)
    ob.location=xyz(p)
    ob.rotation_euler=(xyz(target)-ob.location).to_track_quat('-Z','Y').to_euler()
    return ob
sc.world=bpy.data.worlds.new('Skylight')
sc.world.use_nodes=True
bg=next(n for n in sc.world.node_tree.nodes if n.type=='BACKGROUND')
bg.inputs[0].default_value=(.72,.86,1,1)
bg.inputs[1].default_value=.85
sky=sc.world.node_tree.nodes.new('ShaderNodeTexEnvironment')
sky.image=bpy.data.images.load(str(surfaces/'sky.hdr'))
sky.image.pack()
sky.location=(-580,230)
sc.world.node_tree.links.new(sky.outputs[0],bg.inputs[0])
sun=bpy.data.lights.new('Sun','SUN')
sun.energy=4.05
sun.angle=.04
sun.color=(1,.86,.7)
studio('Sun',sun,(11,14,12),(0,0,0))
cam=bpy.data.cameras.new('Overview')
sc.camera=studio('Overview',cam,(14,20,46),(1.2,1.92,1.62))
cam.lens=46
cam.clip_end=400
street=studio('Approach',bpy.data.cameras.new('Approach'),(.1,2.42,20.56),(-6.07,2.84,1.95))
street.data.lens=36
street.data.clip_end=400
array=studio('Modules',bpy.data.cameras.new('Modules'),(13.85,3.39,15.92),(4.5,2.29,6.45))
array.data.lens=37
array.data.clip_end=400

flush()
# Two didactic sections. Layer/contact positions coincide with the JS particle planes.
garden=sc
garden.name='01 Solar Garden'
def section(name):
    global sc
    sc=bpy.data.scenes.new(name)
    bpy.context.window.scene=sc
    group(name)
    sc.world=bpy.data.worlds.new(name+' studio')
    sc.world.color=(.56,.64,.73)
    sc.camera=studio(name,bpy.data.cameras.new(name),(4,9,32),(0,2.4,0))
    sc.camera.data.type='ORTHO'
    sc.camera.data.ortho_scale=21
    studio(name,sun,(6,10,9),(0,0,0))
    sc.render.resolution_x=1800
    sc.render.resolution_y=1200
    sc.render.engine='CYCLES'
    sc.cycles.samples=16
    sc.render.filepath='//'+name+'.png'
    sc.view_settings.look='AgX - Medium High Contrast'

def terminal(x,y,z,k,positive):
    pole(black,x,z,y,.084,.269)
    pole(k,x,z,y+.078,.125,.23)
    pole(silver,x,z,y+.202,.164,.152,n=6)
    pole(black,x,z,y+.36,.135,.093)
    box(k,x,y-.65,z+.283,.244,.056,.025)
    if positive:box(k,x,y-.65,z+.283,.056,.244,.025)

section('02 Silicon cell')
p_type=material('Boron','e3a58a',.51,.06)
n_type=material('Phosphorus','759ee6',.4,.08)
arc=material('SiNx','153466',.25,.25)
box(silver,0,.15,0,12.14,.3,4.14,.055)
box(p_type,0,1.7,0,12,2.8,4,.038)
box(n_type,0,3.85,0,12,.5,4,.035)
box(arc,0,4.14,0,12,.08,4,.019)
for x in [-4,0,4]:
    box(silver,x,4.32,0,.5,.28,4.04,.04)
    box(white,x,4.462,0,.21,.012,3.96)
    for k in [-1,1]:box(steel,x+.163*k,4.46,0,.034,.018,3.95)
for i in range(24):
    box(silver,0,4.202,-1.92+i*.167,11.94,.035,.023)
for x in [-6,6]:
    box(silver,x,4.92,0,.075,.63,4.05,.021)
    box(steel,x,2.23,-1.97,.106,4.36,.131,.026)
box(silver,0,4.93,-2,12,.65,.065,.023)
box(silver,0,4.641,2,12,.048,.045,.01)
for y in [.365,3.05,3.66,4.04]:
    box(copper if y<3.1 else arc,0,y,2.003,11.87,.016,.009)
# Faint structure of the section, behind all moving carriers.
silk=material('Crystal','f1bfa2',.7)
for i in range(38):
    for j in range(8):
        x=-5.81+i*.31+(j%2)*.155
        rod(silk,(x,.63+j*.306,2),(x,.63+j*.306,2.011),.023,n=6)
for x,y,k in [(-4,4.34,blue),(5.926,.155,copper)]:
    rod(k,(x,y,1.98),(x,y,2.102),.127,n=16)
    rod(silver,(x,y,2.101),(x,y,2.122),.073,n=16)
# Lamp holder, screw base and ferrules.
pole(black,0,2.02,-2.31,.29,.45,.431,32)
for i in range(4):pole(silver,0,2.02,-2.06+i*.076,.059,.356,.32,24)
for s in (-1,1):rod(steel,(s*.4,-1.95,2.02),(s*.66,-1.95,2.02),.113,.069)
flush()
if '--draft' not in sys.argv:export('cell.glb')
# WebGL draws these illustrative overlays dynamically. Supply still equivalents for the .blend.
group('Silicon | Circuit and carriers')
def translucent(name,h,alpha):
    k=material(name,h,.22)
    mat=mats[k]
    shader=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    shader.inputs['Alpha'].default_value=alpha
    mat.diffuse_color=(*color(h)[:3],alpha)
    return k
cover=translucent('Cover glass','79c1ee',.24)
box(cover,0,4.92,0,11.94,.59,4,.036)
box(white,0,3.35,0,12,.5,4)
neg=material('Electron','257de0',.25,0,.24)
hole=material('Hole','e46a32',.27)
for j in range(24):
    x=-5.75+j*.5
    box(neg,x,3.47,2.01,.136,.028,.022)
    box(neg,x,3.47,2.01,.028,.136,.022)
    box(hole,x,3.24,2.01,.136,.028,.022)
wire(black,[(-4,4.34,2.02),(-7,4.34,2.02),(-7.3,4.04,2.02),(-7.3,-1.65,2.02),
            (-7,-1.95,2.02),(7,-1.95,2.02),(7.3,-1.65,2.02),(7.3,-.15,2.02),
            (7,.15,2.02),(6,.15,2.02)],.055)
def sphere(k,x,y,z,r):
    points,faces=spheres[2]
    geo(k,[xyz((x,y,z))+v*r for v in points],faces,smooth=True)
sphere(material('Bulb','ffcd62',.23,0,2.7),0,-1.33,2.02,.62)
for j in range(14):sphere(neg,-6.5+j,-1.95,2.02,.131)
for j in range(6):sphere(neg,-7.3,-1.14+j,2.02,.131)
for j in range(3):
    sphere(neg,-4+j*3,3.86,2.13,.136)
    sphere(hole,-2+j*3,.83+j*.67,2.13,.14)
flush()

section('03 LFP battery')
graphite=material('Graphite layers','405265',.42,.27)
ceramic=material('LFP cathode','b5956c',.48,.21)
sep=material('Membrane','fcf9eb')
box(roof,0,-.224,0,13.07,.35,3.62,.157, n=4)
box(silver,0,-.061,0,13.06,.169,3.61,.062)
box(white,0,2.57,-1.625,13,5.23,.27,.112)
box(mint,0,-.264,1.813,12.5,.047,.024,.01)
for sign,k in [(-1,copper),(1,silver)]:
    x=6.15*sign
    box(k,x,2.5,0,.298,5,3,.025)
    box(roof,6.42*sign,2.54,-.055,.231,5.13,3.44,.073)
    box(white,6.42*sign,2.6,-.015,.247,4.7,3.25,.068)
    box(roof,x,5.041,0,.74,.145,3.545,.043)
    terminal(x,5.107,1.3,red if sign>0 else blue,sign>0)
    for y in [.39,4.61]:
        rod(steel,(x,y,1.489),(x,y,1.57),.092,n=12)
        rod(black,(x,y,1.569),(x,y,1.589),.049,n=6)
for i in range(7):
    y=.17+i*(5-.34)/6
    box(graphite,-4,y,0,4,.34,3,.054)
    for j in [-1,0,1]:box(steel,-4,y+j*.073,1.504,3.92,.013,.012)
    for c in range(7):
        x=2.3+c*.55
        box(ceramic,x,y,0,.47,.34,3,.071,n=3)
        box(oak,x,y,1.496,.29,.158,.041,.018)
    box(sep,0,y,0,.265,.34,3,.048)
    for j in range(3):box(silver,0,y-.07+j*.07,1.499,.132,.029,.019)
box(white,0,7.1,1.3,2.48,1.07,.86,.143,n=4)
box(blue,0,7.1,1.718,2.14,.78,.108,.051)
for j in range(15):
    box(mint,(j-7)*.106,7.194,1.774,.058,.157+.151*cos(j*.82),.019,.008)
for s in [-1,1]:
    rod(steel,(s*1.217,7.1,1.3),(s*1.52,7.1,1.3),.181,.095,12)
flush()
if '--draft' not in sys.argv:export('battery.glb')
group('LFP | Circuit and ions')
wire(black,[(-6.15,5.55,1.3),(-6.15,6.8,1.3),(-5.85,7.1,1.3),
            (5.85,7.1,1.3),(6.15,6.8,1.3),(6.15,5.55,1.3)],.052)
box(translucent('Electrolyte','65d8ed',.33),0,2.5,-.1,4,5,2.7)
box(screen,0,6.88,1.79,1.3,.1,.029)
ion=material('Lithium','00c998',.22,.16,.17)
for j in range(6):
    for c in range(6):
        x=-5.6+((c+j*2)%7)*.55 if c<4 else 2.3+((c+j*3)%7)*.55
        sphere(ion,x,.17+(j+.5)*4.66/6,1.64,.155)
flush()
sc=garden
bpy.context.window.scene=sc
sc.render.engine='CYCLES'
sc.cycles.samples=52
sc.cycles.transparent_max_bounces=20
sc.cycles.use_denoising=True
sc.render.resolution_x=2400
sc.render.resolution_y=1440
sc.render.resolution_percentage=100
sc.view_settings.look='AgX - Medium High Contrast'
sc.render.filepath='//Garden.png'
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        sp=area.spaces.active
        sp.overlay.show_overlays=False
        sp.shading.color_type='TEXTURE'
        sp.shading.type='MATERIAL'
        sp.shading.use_scene_world=True
        sp.shading.use_scene_lights=True
        sp.region_3d.view_perspective='CAMERA'
        sp.region_3d.view_camera_zoom=5
if '--draft' not in sys.argv:bpy.ops.wm.save_as_mainfile(filepath=str(out/'SolarGarden.blend'),compress=True)
if '--render' in sys.argv or '--draft' in sys.argv:
    prefs=bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type='OPTIX'
        prefs.refresh_devices()
        if any(d.type=='OPTIX' for d in prefs.devices):
            for d in prefs.devices:d.use=d.type=='OPTIX'
            sc.cycles.device='GPU'
    except TypeError: pass
    if '--draft' in sys.argv:
        sc.render.resolution_percentage=50
        sc.cycles.samples=8
        sc.render.filepath=str(Path(bpy.app.tempdir).parent/'PVdraft.png')
    bpy.ops.render.render(write_still=True)
    if '--views' in sys.argv:
        for c in [street,array]:
            sc.camera=c
            file=c.name+'.png'
            sc.render.filepath=str(Path(bpy.app.tempdir).parent/file) if '--draft' in sys.argv else '//'+file
            bpy.ops.render.render(write_still=True)
        sc.camera=bpy.data.objects['Overview']
    if '--sections' in sys.argv:
        for section_scene in bpy.data.scenes:
            if section_scene==garden:continue
            section_scene.cycles.device=sc.cycles.device
            bpy.ops.render.render(scene=section_scene.name,write_still=True)
