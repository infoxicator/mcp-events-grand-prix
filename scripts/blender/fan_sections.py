"""Supporter print rows shared by the stand mesh, flag UVs and wardrobe lookup."""

# Row zero is a general admission section. The remaining rows match the
# daylight wardrobe IDs in trackside-motion.ts.
TEAMS = ('mixed', 'mclaren', 'ferrari', 'mercedes', 'redbull', 'aston', 'williams')

def supporter_prints(british):
    # Woven ground, contrasting stripe, piping, wide rail legend, flag numeral.
    return [
        ('#253e50','#c2bbac','#963e42','RACE WEEKEND','GP'),
        ('#c67832','#292e32','#e8d8ae','LANDOSTAND' if british else 'FORZA LANDO','4'),
        ('#9e2836','#efe3cb','#cba949','LEWIS 44' if british else 'TIFOSI  •  16  /  44','44' if british else '16'),
        ('#2c3437','#499d96','#c6cbbe','GEORGE 63','63'),
        ('#273750','#ac3c47','#c2984d','RED BULL FANS','RB'),
        ('#245644','#90a85b','#d1d1b3','ASTON MARTIN FANS','AM'),
        ('#264571','#5492bd','#d8d9cb','WILLIAMS FANS','W'),
    ]
