"""Private companions. Keep the public breeds (especially 不理) untouched."""
def register(breeds, Breed):
    breeds['golden'] = Breed('golden',
        waist=((0,.18,.48),(0,-.20,.49),.17,.18),
        chest=((0,-.22,.48),(.19,.18,.21)), rump=((0,.19,.48),(.18,.16,.18)),
        spine=((.20,.48),(0,.49),(-.20,.50)),
        neck=((0,-.24,.54),(0,-.36,.69)), neck_r=(.13,.115),
        head=(0,-.40,.75), head_r=(.18,.17,.16),
        cheeks=((.08,-.44,.695),(.08,.09,.07)),
        muzzle=((0,-.54,.70),(.105,.12,.075)), nose=((0,-.65,.735),(.047,.028,.03)),
        eye=(.08,-.547,.787), eye_r=(.024,.016,.028),
        ear_top=(.15,-.35,.83), ear_len=.24, ear_tilt=(.03,-.13), ear_r=(.055,.09), ear_flat=.38,
        front=(.105,-.23,.43,.22), back=(.115,.20,.42,.20),
        leg_r=1.18, paw_r=(.066,.085,.042), haunch=(.42,(.10,.13,.14)),
        reach_front=(.29,.42), reach_back=(.27,.41),
        extra=(((0,-.33,.47),(.14,.1,.17)),),
        tail=(((0,.32,.52),.055),((0,.46,.53),.05),((0,.60,.51),.039),((0,.76,.46),.022)),
        light=(((0,-.34,.45),(.14,.14,.21),{}), ((0,-.54,.70),(.12,.13,.085),{})),
        quads=2400, walk_frames=16, run_frames=23, walk_lift=.06, run_lift=.10,
        sit=(-.40,.18), bark_lean=-.35, lie=(.25,.24), lie_back=(.08,.07), tail_lift=-.45)
    shiba = {k:v for k,v in breeds['shiba'].__dict__.items() if k != 'name'}
    # Scale the complete rig on export so every joint and clip keeps its proportions.
    shiba['light'] += (
        ((.057,-.408,.623),(.029,.026,.019),{}),
        ((-.057,-.408,.623),(.029,.026,.019),{}),
        ((.057,-.16,.16),(.047,.065,.16),{'|x|<':.075}),
        ((-.057,-.16,.16),(.047,.065,.16),{'|x|<':.075}),
        ((.065,.15,.15),(.05,.07,.15),{'|x|<':.083}),
        ((-.065,.15,.15),(.05,.07,.15),{'|x|<':.083}),
    )
    breeds['mameshiba'] = Breed('mameshiba', **shiba)
