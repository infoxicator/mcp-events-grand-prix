import {config} from 'dotenv';

// Load local deployment settings before modules select their grid and artwork.
config({path:'.env.local',quiet:true});
