
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

console.log(`Connecting to Supabase: ${supabaseUrl}`);

if (!supabaseUrl || !supabaseKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function test() {
    try {
        const { data, error } = await supabase
            .from('conversations')
            .select('*')
            .limit(5);

        if (error) {
            console.error('Error fetching conversations:', error);
        } else {
            console.log('Conversations:', data);
        }
    } catch (err) {
        console.error('Exception:', err);
    }
}

test();
