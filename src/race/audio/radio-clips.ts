const radioLines = {
 'warm-up': 'Bring the tyres in. Build the rhythm.',
 'rhythm': 'Good rhythm. Hit the apexes. Let the strategy come to us.',
 'clear-air': 'You have clear air. Keep the pressure on.',
 'chequered': 'Chequered flag. Bring the car in.',
 'pit-hold': 'Hold. New tyres going on.',
 'limiter': 'Limiter on. We need a clean exit.',
 'undercut-lap': 'Pit exit clear. Push now. This is the undercut lap.',
 'tyre-wear': 'Tyres are dropping. Manage the rears. Harvest on entry.',
 'drs': 'DRS zone. Use it if the dash is green. Attack.',
 'set-up-pass': 'Within one second. Charge the battery. Set up the pass.',
 'cover-inside': 'Car behind is close. Cover the inside. Keep it clean.',
 'boost-defend': 'Hold the boost for defence on the main straight.',
 'boost-attack': 'Use the boost when the gap opens on the back straight.',
 'box-full-wets': 'Box for full wets. Manage the grip until pit entry.',
 'box-intermediates': 'Box for intermediates. Manage the grip until pit entry.',
 'box-slicks': 'Box for slicks. Manage the grip until pit entry.',
 'repairs': 'Box for repairs. Bring the car back in one piece.',
 'safety-car-box': 'Safety car out. Box this lap for a cheap stop.',
 'yellow': 'Full-course yellow. Slow down and hold position.',
 'restart': 'Safety car in next lap. Hold position and prepare for the restart.',
 'safety-car': 'Safety car out. Close up to the queue and hold position.',
 'watch-grip': 'Stay on these tyres and watch the grip.',
 'undercut-soft': 'Box, box. Soft tyres. We are going for the undercut.',
 'undercut-medium': 'Box, box. Medium tyres. We are going for the undercut.',
 'undercut-hard': 'Box, box. Hard tyres. We are going for the undercut.',
 'box-attack': 'Box this lap. Fresh tyres. Attack to the flag.',
 'copy-box-soft': 'Copy. Box this lap for soft tyres.',
 'copy-box-medium': 'Copy. Box this lap for medium tyres.',
 'copy-box-hard': 'Copy. Box this lap for hard tyres.',
 'copy-box-intermediate': 'Copy. Box this lap for intermediate tyres.',
 'copy-box-full-wet': 'Copy. Box this lap for full wet tyres.',
 'copy-stay-out': 'Copy. Stay out.',
 'box-next-soft': 'Box next lap for soft tyres.',
 'box-next-medium': 'Box next lap for medium tyres.',
 'box-next-hard': 'Box next lap for hard tyres.',
 'box-next-intermediate': 'Box next lap for intermediate tyres.',
 'box-next-full-wet': 'Box next lap for full wet tyres.',
 'stay-out': 'Staying out this lap, as you asked.',
 'box-this-soft': 'Box this lap for soft tyres.',
 'box-this-medium': 'Box this lap for medium tyres.',
 'box-this-hard': 'Box this lap for hard tyres.',
 'box-this-intermediate': 'Box this lap for intermediate tyres.',
 'box-this-full-wet': 'Box this lap for full wet tyres.',
 'late-box': 'Past pit commitment. Box next lap.',
 'late-stay-out': 'Past pit commitment. Stay out to the flag.',
 'entry-committed': 'Pit entry committed. Continue to the box.',
 'fuel-flag-2': 'Fuel tight to the flag. Lift and coast in sector 2.',
 'fuel-flag-3': 'Fuel tight to the flag. Lift and coast in sector 3.',
 'fuel-fia-2': 'Fuel tight for the FIA sample. Lift and coast in sector 2.',
 'fuel-fia-3': 'Fuel tight for the FIA sample. Lift and coast in sector 3.',
 'fuel-sample-2': 'Fuel tight for the sample. Lift and coast in sector 2.',
 'fuel-sample-3': 'Fuel tight for the sample. Lift and coast in sector 3.',
 'preset-push': 'Push now. Full deploy. Attack the car ahead.',
 'preset-box-hard': 'Box, box. Hard tyres. Going for the undercut.',
 'preset-box-soft': 'Box this lap. Fresh softs. Attack to the flag.',
 'preset-box-inter': 'Box for intermediates. Watch the grip on entry.',
 'preset-manage': 'Manage the tyres. Lift and coast, harvest ERS.',
 'preset-defend': 'Car behind is closing. Cover the inside and defend.',
 'preset-stay-out': 'Stay out, stay out. Track position is key.',
 'box-this-wet': 'Box this lap for wet tyres.',
} as const;

type ConsoleOrder = `order-${'push' | 'balanced' | 'manage'}-${'balanced' | 'deploy' | 'harvest'}-${'hold' | 'defend' | 'attack'}`;
export type RadioClip = `radio/${keyof typeof radioLines | ConsoleOrder}`;

const consoleOrder = /^pace (push|balanced|manage), ers (balanced|deploy|harvest), (hold|defend|attack)$/;

function normalize(line: string) {
 return line.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?]+$/, '');
}

const clips = new Map<string, RadioClip>();
for (const id of Object.keys(radioLines) as Array<keyof typeof radioLines>) {
 clips.set(normalize(radioLines[id]), `radio/${id}`);
}

export function findRadioClip(line: string) {
 const normalized = normalize(line);
 const order = normalized.match(consoleOrder);
 return order ? `radio/order-${order[1]}-${order[2]}-${order[3]}` as RadioClip : clips.get(normalized);
}
