import { Hono } from 'hono';
import { supabaseAdmin } from '../lib/supabase/client';

const webhookRoutes = new Hono();

// RevenueCat Webhook Handler
webhookRoutes.post('/revenuecat', async (c) => {
    try {
        const authHeader = c.req.header('Authorization');
        const expectedAuth = `Bearer ${process.env.REVENUECAT_WEBHOOK_SECRET}`;

        // Verify Secret (optional but recommended)
        if (process.env.REVENUECAT_WEBHOOK_SECRET && authHeader !== expectedAuth) {
            return c.json({ error: 'Unauthorized' }, 401);
        }

        const body = await c.req.json();
        const event = body.event;

        if (!event) {
            return c.json({ error: 'Invalid payload' }, 400);
        }

        const { type, app_user_id, product_id, expiration_at_ms } = event;

        console.log(`[RevenueCat Webhook] Received event: ${type} for user: ${app_user_id}, product: ${product_id}`);

        // Handle Expiration
        if (type === 'EXPIRATION') {
            // 1. Find the coach associated with this product
            const { data: coach, error: coachError } = await supabaseAdmin
                .from('coaches')
                .select('id')
                .eq('revenuecat_product_id', product_id)
                .single();

            if (coachError || !coach) {
                console.error(`[RevenueCat Webhook] Coach not found for product: ${product_id}`);
                // Return 200 to acknowledge webhook (don't retry if product is unknown)
                return c.json({ message: 'Coach not found' }, 200);
            }

            // 2. Update status to 'expired'
            // Note: We might want to check if expiration_at_ms is in the past, but usually EXPIRATION event implies it's done.
            const { error: updateError } = await supabaseAdmin
                .from('subscriptions')
                .update({ status: 'expired' })
                .eq('user_id', app_user_id)
                .eq('coach_id', coach.id);

            if (updateError) {
                console.error(`[RevenueCat Webhook] Failed to update subscription:`, updateError);
                return c.json({ error: 'Database update failed' }, 500);
            }

            console.log(`[RevenueCat Webhook] Set subscription to expired for user ${app_user_id} and coach ${coach.id}`);
        }
        // Handle Cancellation (User canceled renewal, but still active until expiration)
        else if (type === 'CANCELLATION') {
            // Typically we don't revoke access yet, just maybe mark "will_not_renew" if schema supported it.
            // For now, we leave it active until EXPIRATION event comes.
            console.log(`[RevenueCat Webhook] User canceled renewal. Access remains active until expiration.`);
        }
        // Handle Renewal / Initial Purchase (Optional redundancy, client usually handles this)
        else if (type === 'RENEWAL' || type === 'INITIAL_PURCHASE') {
            // 1. Find the coach associated with this product
            const { data: coach } = await supabaseAdmin
                .from('coaches')
                .select('id')
                .eq('revenuecat_product_id', product_id)
                .single();

            if (coach) {
                // Upsert active subscription
                await supabaseAdmin
                    .from('subscriptions')
                    .upsert({
                        user_id: app_user_id,
                        coach_id: coach.id,
                        status: 'active'
                    }, { onConflict: 'user_id,coach_id' });

                console.log(`[RevenueCat Webhook] Ensured active subscription for user ${app_user_id}`);
            }
        }

        return c.json({ status: 'processed' });
    } catch (err) {
        console.error(`[RevenueCat Webhook] Error:`, err);
        return c.json({ error: 'Internal Server Error' }, 500);
    }
});

export default webhookRoutes;
