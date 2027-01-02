"""Building blocks of the Elysion sample boards: frames, panels, supplies, stamp areas and the agenda."""
import json, math, os, re, sys
from PIL import ImageFont
HERE=os.path.dirname(os.path.abspath(__file__))
OUT=os.path.join(HERE,"../../apps/business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops")
REG="/System/Library/Fonts/Supplemental/Arial.ttf"
INK,MUTED,WHITE="#1a1c23","#5b6275","#ffffff"
C=dict(yellow="#eab308",orange="#f97316",red="#ef4444",pink="#ec4899",purple="#8b5cf6",blue="#3b82f6",teal="#14b8a6",green="#22c55e",slate="#64748b")
def tint(h,a): return "#"+"".join(f"{round(255-(255-int(h[i:i+2],16))*a):02x}" for i in(1,3,5))
def shade(h,a): return "#"+"".join(f"{round(int(h[i:i+2],16)*(1-a)):02x}" for i in(1,3,5))
els=[]; n=0; frame=None; group=[]; prefix="board"; PLAN=[]; agenda=[]; frames=[]
def nid():
    global n; n+=1; return f"{prefix}-{n}"
def base(t,x,y,w,h,**k):
    e=dict(id=nid(),type=t,x=x,y=y,width=w,height=h,angle=0,strokeColor=INK,backgroundColor="transparent",fillStyle="solid",strokeWidth=1,strokeStyle="solid",roughness=0,opacity=100,groupIds=list(group),frameId=frame,index=None,roundness=None,seed=1000+n*37,version=1,versionNonce=5000+n*91,isDeleted=False,boundElements=[],updated=1,link=None,locked=True)
    e.update(k); els.append(e); return e
LANG=sys.argv[1] if len(sys.argv)>1 else "de"; EN={}; MISSING=[]
if os.path.exists(f"{HERE}/en.json"): EN=json.load(open(f"{HERE}/en.json"))
def tr(s):
    """The boards are written in German; `en.json` holds the English text of every string."""
    if LANG=="de" or not any(c.isalpha() for c in s) or s.endswith(" min") or s in("A","B","C"): return s
    if s in EN: return EN[s]
    if s not in MISSING and s not in EN.values(): MISSING.append(s)
    return s
def slot(*parts):
    """The name of a field or area, the same in every language: area/part/field, made of the English texts."""
    names=[PLAN[len(frames)-1][0],*parts]
    return {"elysionSlot":"/".join(re.sub(r"[^a-z0-9]+","-",EN.get(str(p),str(p)).lower()).strip("-") for p in names)}
ACTION={"Was?":"what","Wer?":"who","Bis wann?":"by-when","Erfolg?":"success"}
def meaning(kind,part,number):
    """What a field is for, the same in every language (`docs/api.md`, "Meanings of fields")."""
    return {"elysionMeaning":{"kind":kind,"part":part,"number":number}}
def wid(s,size): return ImageFont.truetype(REG,100).getlength(s)*size/100
def wrap(s,size,w):
    out=[]
    for p in s.split("\n"):
        line=""
        for word in p.split(" "):
            c=(line+" "+word).strip()
            if line and wid(c,size)>w: out.append(line); line=word
            else: line=c
        out.append(line)
    return out
def text(x,y,s,size=20,color=INK,w=None,align="left",**k):
    if not s: return
    s=tr(s)
    lines=wrap(s,size,w) if w else s.split("\n"); ww=w if (w and align!="left") else max(wid(l,size) for l in lines)+2
    return base("text",x,y,ww,len(lines)*size*1.25,strokeColor=color,text="\n".join(lines),originalText="\n".join(lines),fontSize=size,fontFamily=2,textAlign=align,verticalAlign="top",containerId=None,autoResize=True,lineHeight=1.25,**k)
def rect(x,y,w,h,fill=WHITE,stroke="#d9dde7",**k): return base("rectangle",x,y,w,h,backgroundColor=fill,strokeColor=stroke,roundness={"type":3},**k)
def box(x,y,w,h,s,fill,stroke,size=20,align="center",valign="middle",color=INK,locked=False,**k):
    s=tr(s); r=rect(x,y,w,h,fill,stroke,locked=locked,**k)
    lines=wrap(s,size,w-24); th=len(lines)*size*1.25; tw=max(wid(l,size) for l in lines)+2
    tx=x+(w-tw)/2 if align=="center" else x+12
    t=base("text",tx,y+(h-th)/2 if valign=="middle" else y+12,tw,th,strokeColor=color,text="\n".join(lines),originalText=s,fontSize=size,fontFamily=2,textAlign=align,verticalAlign=valign,containerId=r["id"],autoResize=True,lineHeight=1.25,locked=locked)
    r["boundElements"]=[{"type":"text","id":t["id"]}]; return r
def note(x,y,s,c,w=200,h=160,size=20): return box(x,y,w,h,s,tint(C[c],.55),shade(C[c],.2),size)
def oval(x,y,w,h,fill,stroke=None,**k): return base("ellipse",x,y,w,h,backgroundColor=fill,strokeColor=stroke or fill,**k)
def line(pts,color,sw=2,t="line",fill="transparent",**k):
    x0,y0=pts[0]; p=[[a-x0,b-y0] for a,b in pts]; xs=[a for a,_ in p]; ys=[b for _,b in p]
    return base(t,x0,y0,max(xs)-min(xs),max(ys)-min(ys),strokeColor=color,backgroundColor=fill,strokeWidth=sw,points=p,lastCommittedPoint=None,startBinding=None,endBinding=None,startArrowhead=None,endArrowhead="arrow" if t=="arrow" else None,**({"elbowed":False} if t=="arrow" else {"polygon":False}),**k)
def badge(x,y,d,s,c,size):
    oval(x,y,d,d,C[c]); text(x,y+(d-size*1.25)/2,s,size,WHITE,w=d,align="center")
def pill(x,y,w,s,c,h=40): box(x,y,w,h,s,tint(C[c],.18),tint(C[c],.5),18,color=shade(C[c],.45),locked=True)


def title(x,y,s,size=44,color=INK,**k): return text(x,y,s,size,color,**k)
def pile(x,y,c,count,w=200,h=160,label=None):
    """A supply of empty notes: real copies, the top one is taken away."""
    for i in range(count):
        d=min(i,4)*5; rect(x+d,y+d,w,h,tint(C[c],.55),shade(C[c],.2),locked=False)
    if label: text(x+w+50,y+h/2-26,label,26,MUTED)
def chips(x,y,s,c,count=6,w=240,h=72,size=30):
    for i in range(count): d=min(i,3)*4; box(x+d,y+d,w,h,s,tint(C[c],.45),shade(C[c],.1),size)
def outline(circles,box_):
    """One polygon around overlapping circles and a base, so a cloud is a single element."""
    cx,cy=0,4; out=[]
    for a in range(0,360,8):
        q=math.radians(a); dx,dy=math.cos(q),math.sin(q); best=0; r=0
        while r<80:
            px,py=cx+dx*r,cy+dy*r
            if any((px-a1)**2+(py-b1)**2<=c1*c1 for a1,b1,c1 in circles) or (box_[0]<=px<=box_[2] and box_[1]<=py<=box_[3]): best=r
            r+=.5
        out.append((cx+dx*best,cy+dy*best))
    return out+[out[0]]
CLOUD=outline([(-24,6,17),(-4,-8,23),(22,4,19)],(-24,4,22,23))
def poly(pts,cx,cy,f,fill,stroke=None,sw=1): return line([(cx+a*f,cy+b*f) for a,b in pts],stroke or fill,sw,fill=fill)
def weather(k,cx,cy,f=1):
    star=[(math.cos(a*math.pi/10)*(44 if a%2==0 else 30),math.sin(a*math.pi/10)*(44 if a%2==0 else 30)) for a in range(21)]
    if k==0: poly(star,cx,cy,f,"#facc15",C["yellow"],2)
    if k==1: poly(star,cx+12*f,cy-10*f,f*.72,"#facc15",C["yellow"],2); poly(CLOUD,cx-6*f,cy+12*f,f*.85,"#cbd5e1","#94a3b8")
    if k==2: poly(CLOUD,cx,cy,f,"#94a3b8","#64748b")
    if k==3:
        poly(CLOUD,cx,cy-10*f,f*.9,"#94a3b8","#64748b")
        for d in(-16,2,20): line([(cx+d*f,cy+16*f),(cx+(d-7)*f,cy+34*f)],C["blue"],4)
    if k==4: poly(CLOUD,cx,cy-12*f,f*.9,"#475569","#334155"); poly([(4,6),(-12,26),(0,26),(-7,44),(14,20),(3,20),(10,6),(4,6)],cx,cy,f,"#facc15",C["yellow"])
def face(k,cx,cy,f=1):
    col=["red","orange","yellow","teal","green"][k]
    oval(cx-44*f,cy-44*f,88*f,88*f,tint(C[col],.6),shade(C[col],.1),strokeWidth=2)
    for d in(-15,15): oval(cx+d*f-5*f,cy-16*f,10*f,12*f,INK)
    bend=[-16,-8,0,9,18][k]; line([(cx+(a*22)*f,cy+(20+bend*(1-a*a)-bend*.5)*f) for a in[-1,-.66,-.33,0,.33,.66,1]],INK,4)

def supply(x,y,w,h,s=None):
    rect(x,y,w,h,"#ffffff","#b8c0d0",strokeStyle="dashed",strokeWidth=2)
    if s: text(x+30,y+(h-34*1.25)/2,s,34,MUTED)
W,H,GX,GY=3200,2000,360,420
def new(p,plan):
    global prefix,n,PLAN; prefix=p; n=0; PLAN=plan; els.clear(); agenda.clear(); frames.clear()
def start():
    """The next frame of the plan: background, number, title, subtitle, minutes."""
    global frame
    i=len(frames); t,mins,c,sub=PLAN[i]; t=tr(t); x=(i%4)*(W+GX); y=(i//4)*(H+GY); frame=f"{prefix}-frame-{i+1}"
    frames.append((frame,x,y,f"{i+1} {t}")); agenda.append(dict(id=f"{prefix}-item-{i+1}",title=t,durationMin=mins,frameId=frame))
    base("rectangle",x,y,W,H,backgroundColor=tint(C[c],.07),strokeColor=tint(C[c],.07)); base("rectangle",x,y,W,22,backgroundColor=C[c],strokeColor=C[c])
    badge(x+80,y+80,150,str(i+1),c,76); text(x+280,y+76,t,80); text(x+282,y+184,sub,36,MUTED)
    box(x+W-320,y+110,240,84,f"{mins} min",tint(C[c],.18),tint(C[c],.5),34,color=shade(C[c],.45),locked=True)
    return x,y
def finish():
    global frame
    f,x,y,name=frames[-1]; frame=None
    base("frame",x,y,W,H,strokeWidth=2,strokeColor="#bbbbbb",name=name,locked=False)["id"]=f
def panel(x,y,w,h,t,sub,c,count=0,size=44,fill=.1):
    """An empty area with a heading; its notes wait as a pile at the bottom."""
    rect(x,y,w,h,tint(C[c],fill),tint(C[c],.55),customData=slot(t)); base("rectangle",x+30,y+30,14,size*1.25,backgroundColor=C[c],strokeColor=C[c]); text(x+64,y+30,t,size,w=w-90)
    if sub: text(x+64,y+36+size*1.25,sub,28,MUTED,w=w-100)
    if count: pile(x+(w-220)/2,y+h-200,c,count)
def row(x,y,w,h,items,count=0,gap=30,**k):
    ww=(w-gap*(len(items)-1))/len(items)
    for i,(t,s,c) in enumerate(items): panel(x+i*(ww+gap),y,ww,h,t,s,c,count,**k)
def table(x,y,cols,rows,rh,c,names=None,stampcols=(),hh=96,past=()):
    """Columns (title, width); `names` fills the first column with locked labels; stamp columns are tinted and locked.
    `past`: the part of each column when the rows are actions decided before."""
    for i,(t,w) in enumerate(cols):
        box(x,y,w,hh,t,C[c],C[c],38,color=WHITE,locked=True)
        for r in range(rows):
            yy=y+hh+16+r*(rh+14)
            if names and t==cols[0][0]: box(x,yy,w,rh,names[r],tint(C[c],.18),tint(C[c],.4),34,locked=True)
            else: rect(x,yy,w,rh,tint(C[c],.1) if t in stampcols else WHITE,tint(C[c],.4),locked=t in stampcols,customData={**slot(names[r] if names else r+1,t),**(meaning("past-action",past[i],r+1) if past else {})})
        x+=w+20
def card(x,y,w,t,c,fields,lw=230,gap=20,action=None):
    """A card with a header and labelled empty fields: (label, hint, height). `action`: the number of the action it holds."""
    h=110+30+sum(f[2]+gap for f in fields)+10
    rect(x,y,w,h,WHITE,tint(C[c],.6)); base("rectangle",x,y,w,110,backgroundColor=C[c],strokeColor=C[c],roundness={"type":3}); text(x+40,y+28,t,44,WHITE); yy=y+140
    for a,b,fh in fields:
        text(x+34,yy+14,a,34,w=lw-20)
        if b: text(x+34,yy+14+len(wrap(tr(a),34,lw-20))*42+4,b,24,MUTED,w=lw-14)
        rect(x+30+lw,yy,w-60-lw,fh,tint(C[c],.1),tint(C[c],.5),locked=False,customData={**slot(t,a),**(meaning("action",ACTION[a],action) if action else {})}); yy+=fh+gap
    return h
def steps(x,y,w,h,t,items,c):
    rect(x,y,w,h); text(x+50,y+45,t,54); d=(h-180)/len(items)
    for k,(a,b) in enumerate(items): yy=y+165+k*d; badge(x+50,yy,76,str(k+1),c,36); text(x+150,yy+14,a,40); text(x+150,yy+76,b,32,MUTED,w=w-185)
def stampcaption(x,y,w): text(x,y,"Stempel unten in der Leiste wählen und in das passende Feld setzen",30,MUTED,w=w,align="center")
def zones(x,y,w,h,items,draw=None,f=1.9):
    """Areas to put a stamp on: a big picture or number and a caption at the top, the rest is free."""
    k=len(items); ww=(w-20*(k-1))/k
    for i,(t,s,c) in enumerate(items):
        xx=x+i*(ww+20); rect(xx,y,ww,h,tint(C[c],.14),tint(C[c],.6),customData=slot(t))
        if draw: draw(i,xx+ww/2,y+115,f); ty=y+215
        else: ty=y+30
        text(xx,ty,t,42,w=ww,align="center"); text(xx,ty+58,s,30,MUTED,w=ww,align="center")
WEATHER=[("Sonnig","richtig gut","yellow"),("Heiter","gut","teal"),("Bewölkt","geht so","blue"),("Regen","müde, belastet","purple"),("Gewitter","gerade schwer","slate")]
def leaf(cx,cy,w,h,deg,c="#4ade80",s="#16a34a"): base("ellipse",cx-w/2,cy-h/2,w,h,backgroundColor=c,strokeColor=s,strokeWidth=2,angle=math.radians(deg)%(2*math.pi))
def rain(cx,cy,n=5,c="#7f93ad"):
    for i in range(n): line([(cx-90+i*45,cy+(i%2)*26),(cx-106+i*45,cy+44+(i%2)*26)],c,5)
def sun(cx,cy,r=80):
    for a in range(12): q=a*math.pi/6; line([(cx+math.cos(q)*r*1.25,cy+math.sin(q)*r*1.25),(cx+math.cos(q)*r*1.6,cy+math.sin(q)*r*1.6)],"#f59e0b",9)
    oval(cx-r,cy-r,2*r,2*r,"#fde047","#f59e0b",strokeWidth=4); 
    for d in(-26,26): oval(cx+d-6,cy-20,12,15,INK)
    line([(cx+a*32,cy+24-16*a*a) for a in(-1,-.5,0,.5,1)],INK,5)
def garden(x,y):
    """Time invested as a garden: from a dry twig to an apple tree."""
    signs=[("1: Verlorene Zeit","nichts gewachsen","red"),("2: Wenig Nutzen","ein kleiner Keim","orange"),("3: Hält sich die Waage","es wächst langsam","yellow"),("4: Hat sich gelohnt","es blüht","teal"),("5: Jede Minute wert","reiche Ernte","green")]
    for i,s in enumerate(["#d5dae2","#dbe5ee","#d9ecf7","#cdebfd","#bfe6ff"]): base("rectangle",x+i*608,y,609,870,backgroundColor=s,strokeColor=s,customData=slot(i+1))
    g=y+640
    poly([(0,0)]+[(a*40,-(70+a*2.4+46*math.sin(a/9))) for a in range(77)]+[(3040,0),(0,0)],x,g+10,1,"#b5dcb0","#b5dcb0")
    for i,s in enumerate(["#a78b6f","#9a7b57","#7fa65a","#65b45a","#4fb257"]): base("rectangle",x+i*608,g,609,230,backgroundColor=s,strokeColor=s)
    for i,(t,s,cc) in enumerate(signs):
        xx=x+i*608; rect(xx+44,y+722,520,126,"#fffdf7",C[cc],strokeWidth=4); badge(xx+62,y+745,80,t.split(":")[0],cc,42); text(xx+160,y+740,tr(t).split(": ")[1],34); text(xx+160,y+788,s,25,MUTED)
    # 1 a dry twig under a dark cloud
    c=x+304; poly(CLOUD,c-60,y+130,3.1,"#8492a6","#64748b",3); rain(c-60,y+215)
    line([(c,g),(c+4,g-90),(c+26,g-150),(c+74,g-176),(c+112,g-150)],"#7c5a3a",12); line([(c+8,g-96),(c-40,g-140)],"#7c5a3a",8); leaf(c+116,g-122,26,58,12,"#c69a5b","#8a6a3a"); leaf(c-66,g+4,54,22,8,"#c69a5b","#8a6a3a")
    for a,b in[(-190,-120),(60,150),(-60,-10)]: line([(c+a,g+16),(c+a+22,g+34),(c+a+14,g+52),(c+b,g+62)],"#6b5138",4)
    # 2 a sprout
    c=x+912; poly(CLOUD,c+40,y+140,2.5,"#cbd5e1","#94a3b8",3); oval(c-90,g-26,180,60,"#7a5b3c","#7a5b3c"); line([(c,g-20),(c-4,g-70),(c+4,g-128)],"#16a34a",11); leaf(c-40,g-146,92,40,24); leaf(c+46,g-150,92,40,-26)
    # 3 a young plant
    c=x+1520; poly(CLOUD,c-130,y+120,1.9,"#f8fafc","#cbd5e1",3); oval(c-100,g-22,200,56,"#6b4f33","#6b4f33"); line([(c,g-14),(c-8,g-130),(c+4,g-290)],"#15803d",13)
    for h,w in[(80,120),(150,112),(220,92)]: leaf(c-w/2-6,g-h-18,w,44,24); leaf(c+w/2+4,g-h-40,w,44,-24)
    leaf(c+4,g-318,40,78,0)
    # 4 flowers and a butterfly
    c=x+2128
    for dx,h,col,s in[(-120,300,"#f9a8d4","#db2777"),(10,410,"#fda4af","#e11d48"),(140,250,"#c4b5fd","#7c3aed")]:
        line([(c+dx,g),(c+dx-6,g-h/2),(c+dx,g-h)],"#15803d",11); leaf(c+dx-46,g-h*.36,86,36,26); leaf(c+dx+44,g-h*.5,86,36,-26)
        for a in range(8): q=a*math.pi/4; leaf(c+dx+math.cos(q)*48,g-h+math.sin(q)*48,58,36,a*45,col,s)
        oval(c+dx-27,g-h-27,54,54,"#fde047","#f59e0b",strokeWidth=3)
    bx,by=c-190,y+190; leaf(bx-22,by-14,54,36,40,"#fb923c","#c2410c"); leaf(bx+22,by-14,54,36,-40,"#fb923c","#c2410c"); leaf(bx-16,by+18,38,28,-30,"#fdba74","#c2410c"); leaf(bx+16,by+18,38,28,30,"#fdba74","#c2410c"); line([(bx,by-26),(bx,by+34)],INK,7)
    # 5 an apple tree in the sun
    c=x+2720; sun(x+2908,y+140,72); poly([(-34,0),(-22,-150),(-90,-230),(-66,-246),(0,-190),(60,-250),(84,-232),(24,-146),(36,0),(-34,0)],c-20,g+6,1,"#8b5e34","#6b4423",3)
    for dx,dy,r in[(-130,-290,105),(110,-290,108),(-60,-400,112),(70,-405,108),(0,-300,120)]: oval(c-20+dx-r,g+dy-r,2*r,2*r,"#4ade80","#4ade80")
    for dx,dy,r in[(-100,-420,46),(60,-460,40),(-150,-320,38)]: oval(c-20+dx-r,g+dy-r,2*r,2*r,"#86efac","#86efac")
    for dx,dy in[(-170,-260),(-90,-350),(-20,-280),(60,-370),(150,-300),(20,-460),(-60,-230),(110,-230)]: oval(c-20+dx-19,g+dy-19,38,38,"#ef4444","#b91c1c",strokeWidth=3); line([(c-20+dx,g+dy-19),(c-14+dx,g+dy-32)],"#6b4423",4)
    poly([(-62,-60),(62,-60),(46,10),(-46,10),(-62,-60)],c+170,g+6,1,"#d6a266","#8b5e34",3)
    for dx,dy in[(-34,-66),(0,-74),(34,-66)]: oval(c+170+dx-20,g+dy-14,40,40,"#ef4444","#b91c1c",strokeWidth=3)
    line([(c+108,g-52),(c+232,g-52)],"#8b5e34",8)
def ship(cx,cy,f,deg=0,sail=2):
    q=math.radians(deg); R=lambda P:[(a*math.cos(q)-b*math.sin(q),a*math.sin(q)+b*math.cos(q)) for a,b in P]
    line([(cx+a*f,cy+b*f) for a,b in R([(0,0),(0,-250)])],"#7c4a1e",10)
    if sail: poly(R([(14,-240),(150,-40),(14,-40),(14,-240)]),cx,cy,f,"#fb7185","#e2536b",3)
    if sail>1: poly(R([(-14,-210),(-120,-40),(-14,-40),(-14,-210)]),cx,cy,f,"#ffffff","#cbd5e1",3)
    poly(R([(-165,-20),(175,-20),(120,55),(-115,55),(-165,-20)]),cx,cy,f,"#a86632","#6b3f17",4)
def voyage(x,y):
    """The meeting as a trip: from the storm to the island."""
    signs=[("1: Verlorene Zeit","gekentert","red"),("2: Wenig Nutzen","kaum Fahrt gemacht","orange"),("3: Hält sich die Waage","ruhig getrieben","yellow"),("4: Hat sich gelohnt","Wind in den Segeln","teal"),("5: Jede Minute wert","Insel erreicht","green")]
    for i,s in enumerate(["#aab4c3","#c3cdd9","#d6e4ee","#cbe9fb","#bde6ff"]): base("rectangle",x+i*608,y,609,870,backgroundColor=s,strokeColor=s,customData=slot(i+1))
    g=y+560; X=[x+304+i*608 for i in range(5)]
    poly(CLOUD,X[0]-20,y+130,3.6,"#475569","#334155",3); poly([(4,6),(-12,26),(0,26),(-7,44),(14,20),(3,20),(10,6),(4,6)],X[0]+20,y+170,3.6,"#facc15",C["yellow"],3); rain(X[0]-90,y+235,4,"#64748b"); ship(X[0]+10,g+20,1,58,1)
    poly(CLOUD,X[1]+20,y+130,3,"#8492a6","#64748b",3); rain(X[1]+20,y+215); ship(X[1],g+10,1,-5,0)
    poly(CLOUD,X[2]-90,y+120,2.4,"#f8fafc","#cbd5e1",3); ship(X[2],g+10,1,0,1)
    for k in range(3): line([(X[3]-280+a*18,y+190+k*62+12*math.sin(a*.8+k)) for a in range(8)],"#60a5fa",7)
    ship(X[3]+40,g+5,1.3,-6,2)
    sun(X[4]+172,y+130,72); ship(X[4]-190,g+10,.8,0,2)
    poly([(-190,30)]+[(-190+a*20,-74*math.sin(a*math.pi/21)) for a in range(22)]+[(230,30),(-190,30)],X[4]+75,g+20,1,"#f6d58e","#d9a94a",3)
    px=X[4]+90; line([(px,g-40),(px+12,g-150),(px+44,g-260)],"#8b5e34",20)
    for a in(-155,-120,-62,-25,8,172): q=math.radians(a); leaf(px+44+math.cos(q)*66,g-262+math.sin(q)*40,140,34,a if a>-90 else a+180,"#22c55e","#15803d")
    for d in(-12,16): oval(px+44+d-13,g-262,26,26,"#8b5e34","#6b4423")
    cx=px+130; rect(cx-52,g-44,104,56,"#a86632","#6b3f17",strokeWidth=4); poly([(-52,0),(-40,-34),(40,-34),(52,0),(-52,0)],cx,g-44,1,"#c98443","#6b3f17",4); oval(cx-9,g-34,18,20,"#facc15","#a16207",strokeWidth=3)
    for dx in(-28,0,26): oval(cx+dx-11,g-62,22,22,"#facc15","#a16207",strokeWidth=2)
    for d,col,ph in[(30,"#6db6da",0),(85,"#4d9fca",1.4)]: poly([(a*20,10*math.sin(a*.62+ph)) for a in range(153)]+[(3040,310-d),(0,310-d),(0,0)],x,g+d,1,col,col)
    for i,(t,s,cc) in enumerate(signs):
        xx=x+i*608; rect(xx+44,y+722,520,126,"#fffdf7",C[cc],strokeWidth=4); badge(xx+62,y+745,80,t.split(":")[0],cc,42); text(xx+160,y+740,tr(t).split(": ")[1],34); text(xx+160,y+788,s,25,MUTED)
def roti(x,y,picture,a,b,bye):
    picture(x+80,y+300); stampcaption(x+80,y+1184,3040)
    row(x+80,y+1240,3040,550,[a,b],12); box(x+80,y+1820,3040,110,bye,C["purple"],C["purple"],46,color=WHITE,locked=True)
def intro(big,tag,fields,rules):
    x,y=start(); c=PLAN[0][2]
    rect(x+80,y+310,1120,1610,C[c],C[c]); text(x+160,y+390,big,110,WHITE); text(x+160,y+750,tag,46,tint(C[c],.12))
    for k,a in enumerate(fields): yy=y+1000+k*210; text(x+160,yy+50,a,38,tint(C[c],.12)); rect(x+500,yy,620,150,WHITE,WHITE,locked=False,customData=slot(a))
    text(x+1320,y+320,"Ablauf",56); m=len(PLAN); d=1400/(m-1); line([(x+1364,y+480),(x+1364,y+480+1400-10)],"#cfd4e1",5)
    for k,(t,mi,cc,_) in enumerate(PLAN): yy=y+436+k*d; badge(x+1320,yy,88,str(k+1),cc,40); text(x+1440,yy+18,tr(t).split(":")[0],40); text(x+2100,yy+21,f"{mi} min",34,MUTED)
    rect(x+2300,y+310,820,1610); text(x+2360,y+360,"So arbeiten wir",56)
    for k,(a,b) in enumerate(rules): yy=y+510+k*340; base("rectangle",x+2360,yy,12,250,backgroundColor=C[c],strokeColor=C[c]); text(x+2410,yy,a,42); text(x+2410,yy+70,b,36,MUTED,w=660)
    finish()
def whys(x,y,heads,colors):
    for k,cc in enumerate(colors):
        xx=x+80+k*1535; rect(xx,y+300,1505,1640,WHITE,tint(C[cc],.6)); box(xx+30,y+330,1445,110,heads[k],tint(C[cc],.3),C[cc],46)
        text(xx+30,y+470,"5-mal warum",42); text(xx+620,y+470,"Ideen: Was liegt in unserer Hand?",42)
        for j in range(5):
            yy=y+545+j*275; rect(xx+30,yy,540,215,tint(C[cc],.1+.07*j),C[cc],locked=False,customData=slot(heads[k],"why",j+1)); text(xx+50,yy+14,["Warum ist das so?","Und warum?","Und warum?","Und warum?","Eigentliche Ursache"][j],26,MUTED)
            if j<4: line([(xx+300,yy+220),(xx+300,yy+270)],C[cc],4,"arrow")
        rect(xx+620,y+545,855,1315,tint(C["yellow"],.08),tint(C["yellow"],.5),customData=slot(heads[k],"ideas")); pile(xx+940,y+1655,"yellow",16)
def themes(x,y,names,how,c):
    for k,cc in enumerate(["pink","purple","blue","teal","yellow","orange"]):
        xx=x+80+(k%3)*810; yy=y+300+(k//3)*825; rect(xx,yy,785,800,tint(C[cc],.1),C[cc],strokeStyle="dashed",strokeWidth=3,customData=slot(names[k])); box(xx+30,yy+30,725,96,names[k],WHITE,C[cc],40)
    steps(x+2530,y+300,590,1625,"So geht es",how,c)
def actions(x,y,names,c,h=(240,120,120,250)):
    for k,t in enumerate(names): card(x+80+k*1023,y+300,993,t,c,[("Was?","beginnt mit einem Verb",h[0]),("Wer?","eine Person",h[1]),("Bis wann?","",h[2]),("Erfolg?","Woran merken wir es?",h[3])],action=k+1)
def matrix(x,y,w,h,c="red"):
    """Likelihood by impact, 3 by 3; notes are dragged into the cells."""
    cw,ch=(w-120)/3,(h-90)/3
    for r in range(3):
        for k in range(3): q=k+2-r; cc=["green","green","yellow","orange","red"][q]; rect(x+120+k*cw,y+r*ch,cw-12,ch-12,tint(C[cc],.2),tint(C[cc],.6))
        text(x,y+r*ch+ch/2-20,["hoch","mittel","gering"][r],28,MUTED)
    for k in range(3): text(x+120+k*cw,y+h-75,["geringe Folgen","mittlere Folgen","schwere Folgen"][k],30,MUTED,w=cw-12,align="center")
def save(name):
    for i in range(len(frames)-1):
        if i%4<3: ax=(i%4)*(W+GX)+W; ay=(i//4)*(H+GY)+H/2; line([(ax+70,ay),(ax+GX-70,ay)],"#a7afc0",8,"arrow")
    meant=[tuple(e["customData"]["elysionMeaning"].values()) for e in els if "elysionMeaning" in e.get("customData",{})]
    assert len(meant)==len(set(meant)),[m for m in meant if meant.count(m)>1]
    assert len(frames)==len(PLAN); os.makedirs(f"{OUT}/{LANG}",exist_ok=True)
    json.dump(dict(type="excalidraw",version=2,source="https://github.com/GravionLabs/elysion",elements=els,appState={"viewBackgroundColor":"#ffffff"},files={},elysionAgenda=agenda),open(f"{OUT}/{LANG}/{name}.excalidraw","w"),ensure_ascii=False,separators=(",",":"))
    slots=[e["customData"]["elysionSlot"] for e in els if "customData" in e]; assert len(slots)==len(set(slots)),[s for s in slots if slots.count(s)>1]
    ids=[e["id"] for e in els]; assert len(ids)==len(set(ids)); print(f"{name}: {len(els)} elements, {len(frames)} areas, {sum(a['durationMin'] for a in agenda)} min")
    by={e["id"]:e for e in els}; T=[e for e in els if e["type"]=="text"]; out=lambda e,p:e["x"]<p["x"]-1 or e["x"]+e["width"]>p["x"]+p["width"]+1 or e["y"]<p["y"]-1 or e["y"]+e["height"]>p["y"]+p["height"]+1
    hit=lambda a,b:a["x"]<b["x"]+b["width"]-2 and b["x"]<a["x"]+a["width"]-2 and a["y"]<b["y"]+b["height"]-2 and b["y"]<a["y"]+a["height"]-2
    for e in T:
        p=by.get(e["containerId"] or e["frameId"])
        if p and out(e,p): print("  OVERFLOW",e["text"][:50])
    F=[e for e in T if not e["containerId"]]
    for i,a in enumerate(F):
        for b in F[i+1:]:
            if a["frameId"]==b["frameId"] and hit(a,b): print("  TEXTS MEET",a["text"][:40],"|",b["text"][:40])
        for b in els:
            if b["type"]=="rectangle" and not b["locked"] and b["width"]==200 and b["frameId"]==a["frameId"] and hit(a,b): print("  NOTE ON TEXT",a["text"][:50]); break
    R=[e for e in els if e["type"]=="rectangle" and e["frameId"] and not(not e["locked"] and e["width"] in(200,240,320,330,360)) and e["width"]!=14]
    inside=lambda a,b:a["x"]>=b["x"]-1 and a["y"]>=b["y"]-1 and a["x"]+a["width"]<=b["x"]+b["width"]+1 and a["y"]+a["height"]<=b["y"]+b["height"]+1
    for i,a in enumerate(R):
        for b in R[i+1:]:
            if a["frameId"]==b["frameId"] and hit(a,b) and not inside(a,b) and not inside(b,a): print("  AREAS MEET",a["frameId"],[round(a[q]) for q in("x","y","width","height")],[round(b[q]) for q in("x","y","width","height")])
