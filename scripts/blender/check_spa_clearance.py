"""Sweep all Spa race, pit and pit-box stations against every scenery mesh."""
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent))
from check_silverstone_clearance import check as sweep, check_saved


def check(path,height):
    sweep(path,height,venue='Spa-Francorchamps',landmark='ArdennesRadar')


if __name__ == '__main__':
    check_saved('spa-francorchamps',check)
