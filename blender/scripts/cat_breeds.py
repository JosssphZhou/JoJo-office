"""卡皮的独立造型参数。单位米，Z 向上，脸朝 -Y；不复用狗的肌肉和腿部比例。"""
HEAD = (0.0, -0.23, 0.455)
HEAD_RADIUS = (0.192, 0.148, 0.169)
HEAD_SCALE = 1.30
HEAD_LIFT = .018
MODEL_SCALE = .69


def head_point(point):
    return tuple(HEAD[i]+(point[i]-HEAD[i])*HEAD_SCALE+(HEAD_LIFT if i==2 else 0) for i in range(3))


def head_bone(name):
    return name in ('head','jaw') or name.startswith(('eye_','lid_','ear_'))
TAIL_LENGTH = 0.78
TAIL_BONES = 12
COLORS = {
    'Coat': '#ffffff', 'Pink': '#e9acaf', 'Nose': '#c97785',
    'Eye': '#87b970', 'Ink': '#343a38', 'Shine': '#fffef5',
}
# Pale silver-grey, balanced against the office's cool Coat multiplier.
TABBY = (0.845, 0.835, 0.815)
WHITE = (1.0, 0.985, 0.96)
SHADE = (0.065, 0.060, 0.052)
