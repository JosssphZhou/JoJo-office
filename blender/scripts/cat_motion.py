"""卡皮的动作。短腿不牵扯躯干；十二节尾巴保持圆滑，睡眠时覆盖鼻子。"""
import math
from mathutils import Vector
from aokit import Pose, wave
from cat_breeds import HEAD, TAIL_LENGTH, TAIL_BONES, MODEL_SCALE, head_point, head_bone


def bones():
    out=[]
    def bone(name,at,parent='root',end=None):
        out.append((name,at,end or (at[0],at[1],at[2]+.06),parent,True))
    bone('root',(0,0,0),None)
    for name,at in [('hips',(0,.16,.2)),('spine',(0,0,.22)),('chest',(0,-.16,.26)),('neck',(0,-.20,.34)),('head',HEAD),('jaw',(0,-.36,.39))]:
        bone(name,at,'head' if name=='jaw' else 'root')
    for sx,s in ((1,'L'),(-1,'R')):
        bone('eye_'+s,(sx*.077,-.36,.454),'head')
        bone('lid_'+s,(sx*.077,-.36,.454),'head')
        bone('ear_'+s,(sx*.145,-.18,.575),'head')
        bone('ear_tip_'+s,(sx*.185,-.18,.70),'ear_'+s)
        for kind,y in [('front',-.185),('back',.19)]:
            for part,z in [('upper',.22),('lower',.105),('paw',.036)]:
                bone(kind+'_'+part+'_'+s,(sx*.123,y,z))
    for i in range(TAIL_BONES):
        y=.30+TAIL_LENGTH*i/(TAIL_BONES-1)
        bone(f'tail_{i+1}',(0,y,.19),end=(0,y+.06,.19))
    return [(name,head_point(at),head_point(end),parent,deform) if head_bone(name)
            else (name,at,end,parent,deform) for name,at,end,parent,deform in out]


def catmull(points,t):
    u=min(len(points)-1-.000001,t*(len(points)-1));i=int(u);s=u-i
    p0,p1,p2,p3=[Vector(points[max(0,min(len(points)-1,k))]) for k in [i-1,i,i+1,i+2]]
    return .5*((2*p1)+(-p0+p2)*s+(2*p0-5*p1+4*p2-p3)*s*s+(-p0+3*p1-3*p2+p3)*s*s*s)


def tail(p,kind,t):
    if kind=='sleep':
        path=[(0,.29,.12),(.21,.29,.12),(.31,.14,.12),(.30,-.04,.14),(.22,-.23,.16),(.10,-.40,.205),(-.065,-.44,.255)]
    elif kind in ('sit','groom','purr'):
        path=[(0,.29,.10),(.22,.27,.10),(.33,.09,.10),(.32,-.12,.09),(.24,-.29,.088),(.055,-.35,.086)]
    else:
        path=[(0,.29,.19),(.06,.45,.23),(.09,.62,.31),(.05,.79,.38),(.02,.91,.46)]
    for i in range(TAIL_BONES):
        u=i/(TAIL_BONES-1)
        at=catmull(path,u)
        if kind in ('sit','groom','purr','sleep'): at.z+=.035*math.sin(math.pi*u)
        tangent=(catmull(path,min(1,u+.003))-catmull(path,max(0,u-.003))).normalized()
        yaw=math.atan2(-tangent.x,tangent.y)
        pitch=math.atan2(tangent.z,math.hypot(tangent.x,tangent.y))
        rest=Vector((0,.30+TAIL_LENGTH*u,.19))
        d=at-rest
        if kind not in ('sleep','purr'):d.x+=.008*u*wave(t,1)
        p.move(f'tail_{i+1}',x=d.x,y=d.y,z=d.z).turn(f'tail_{i+1}',(0,0,1),yaw).turn(f'tail_{i+1}','x',pitch)


def posture(kind,t):
    p=Pose()
    asleep=kind in ('sleep','purr')
    for s in ('L','R'):
        # Both alternatives exist on the same smooth face: push the unused one inside it.
        # Keep the hidden alternative well inside the smaller face and retain
        # the loader's minimum open-eye/closed-lid separation in model metres.
        hidden=.09/MODEL_SCALE
        p.move('eye_'+s,y=hidden if asleep else 0)
        p.move('lid_'+s,y=0 if asleep else hidden)
    bob=.002*wave(t,1)
    if kind in ('sit','groom'):
        p.move('head',y=.025,z=.025+bob)
        p.move('chest',z=-.016)
        p.move('hips',z=-.025)
        for s in ('L','R'):
            for part in ('upper','lower','paw'):
                p.move('back_'+part+'_'+s,y=-.06,z=.025)
    elif asleep:
        p.move('head',y=-.018,z=-.137+bob).turn('head','x',.08)
        p.move('chest',z=-.065+bob*.5)
        p.move('hips',z=-.105+bob*.5)
        for s in ('L','R'):
            for kind0 in ('front','back'):
                for part in ('upper','lower','paw'):
                    p.move(kind0+'_'+part+'_'+s,y=.06 if kind0=='front' else -.07,z=.05)
    else:
        p.move('head',z=bob)
        p.move('chest',z=bob*.5)
    tail(p,kind,t)
    return p


def stand(t):
    p=posture('stand',t)
    p.turn('head','z',.035*wave(t,1))
    return p


def sit(t):
    p=posture('sit',t)
    p.turn('head','z',.05*wave(t,1))
    return p


def sleep(t):
    return posture('sleep',t)


def walk(t):
    p=posture('walk',t)
    for sx,s in ((1,'L'),(-1,'R')):
        for kind,phase in [('front',0),('back',.5)]:
            a=wave(t,1,phase+(0 if sx==1 else .5))
            lift=max(0,wave(t,1,phase+(0 if sx==1 else .5)+.25))
            bend_leg(p,kind,s,.48*a,-.85*lift,lift*.014+.018*abs(a))
    return p


def bend_leg(p,kind,side,upper,knee,lift=0):
    """Forward kinematics for the existing independent sibling bones.

    Their parent contract stays intact; each lower joint receives both the
    upper segment's endpoint and its accumulated angle instead of translating
    three rigid pieces together.
    """
    prefix=kind+'_'
    lower=upper+knee
    knee_y=.115*math.sin(upper)
    knee_z=.115*(1-math.cos(upper))+lift
    paw_y=knee_y+.069*math.sin(lower)
    paw_z=knee_z+.069*(1-math.cos(lower))
    p.turn(prefix+'upper_'+side,'x',upper).move(prefix+'upper_'+side,z=lift)
    p.turn(prefix+'lower_'+side,'x',lower).move(prefix+'lower_'+side,y=knee_y,z=knee_z)
    p.move(prefix+'paw_'+side,y=paw_y,z=paw_z)


def sniff(t):
    p=posture('stand',t)
    p.move('head',y=-.015,z=-.024).turn('head','x',.12+.025*wave(t,3))
    return p


def groom(t):
    p=posture('groom',t)
    p.turn('head','x',.17+.05*wave(t,4)).turn('head','z',-.15)
    for part in ('upper','lower','paw'):
        p.move('front_'+part+'_L',x=-.045,y=-.045,z=(.32 if part=='paw' else .23)+.01*wave(t,4))
    return p


def stretch(t):
    p=posture('stand',t)
    p.move('head',y=-.09,z=-.16).turn('head','x',-.04)
    p.move('chest',y=-.03,z=-.055)
    p.move('hips',z=.02)
    for s in ('L','R'):
        bend_leg(p,'front',s,-.60,.85)
        for part in ('upper','lower','paw'):
            p.move('front_'+part+'_'+s,y=-.11)
    return p


def purr(t):
    p=posture('purr',t)
    for s,phase in [('L',0),('R',.5)]:
        for part in ('upper','lower','paw'):
            p.move('front_'+part+'_'+s,y=-.08,z=-.012+.005*wave(t,4,phase))
    return p


def jump(t):
    p=posture('stand',t)
    a=math.sin(math.pi*t)**2
    p.turn('head','x',-.12*a)
    for s in ('L','R'):
        for kind,d in [('front',-.10),('back',.10)]:
            for part in ('upper','lower','paw'):
                p.move(kind+'_'+part+'_'+s,y=d*a,z=.035*a)
    return p


def clips():
    # Shorter legs take proportionally quicker steps at the unchanged office speed.
    return {'stand':(72,stand),'walk':(round(20*MODEL_SCALE),walk),'sniff':(72,sniff),'sit':(72,sit),'sleep':(120,sleep),
            'groom':(72,groom),'stretch':(72,stretch),'purr':(72,purr),'jump':(24,jump)}
