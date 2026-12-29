/* Payment helper shared by checkout and the order confirmation page.
   Live flow: Edge Function creates/reuses a Razorpay order -> hosted Razorpay
   Checkout opens -> Edge Function verifies the signature and captures.
   The browser never decides whether a payment succeeded. */
import { Store } from './store.js';

export function isMockBackend() {
  return Store.config?.backend === 'mock';
}

let razorpayLoading = null;
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (razorpayLoading) return razorpayLoading;
  razorpayLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = () => window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Payment window could not load.'));
    s.onerror = () => { razorpayLoading = null; reject(new Error('Could not reach the payment provider. Check your connection and try again.')); };
    document.head.appendChild(s);
  });
  return razorpayLoading;
}

/**
 * Open Razorpay hosted checkout for a pending ASH order and verify the result
 * server-side. Resolves with { status: 'paid' | 'pending' | 'failed', message? }.
 * 'pending' means the payment was not completed or could not be confirmed yet —
 * the webhook may still confirm it, so the order page should be checked.
 */
export async function payWithRazorpay({ orderId, token, onBusy }) {
  if (onBusy) onBusy(true);
  let started;
  try {
    started = await Store.api.startPayment({ orderId, token: token || null });
  } catch (err) {
    if (onBusy) onBusy(false);
    return { status: 'pending', message: err?.message || 'Could not start payment.' };
  }
  if (!started || !started.ok) {
    if (onBusy) onBusy(false);
    const code = started?.error || '';
    if (code === 'RESERVATION_EXPIRED') return { status: 'failed', message: started.message || 'The payment window for this order has expired. Please place a new order.' };
    if (code === 'NOT_PAYABLE' || code === 'ORDER_NOT_FOUND') return { status: 'failed', message: started.message || 'This order is not awaiting payment.' };
    return { status: 'pending', message: started?.message || 'Online payment is not available right now.' };
  }
  let Razorpay;
  try { Razorpay = await loadRazorpay(); }
  catch (err) { if (onBusy) onBusy(false); return { status: 'pending', message: err.message }; }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => { if (settled) return; settled = true; if (onBusy) onBusy(false); resolve(result); };
    let rzp;
    try {
      rzp = new Razorpay({
        key: started.key_id,
        amount: started.amount,
        currency: started.currency || 'INR',
        name: started.name || 'Ashcollection',
        description: started.description || 'Order payment',
        order_id: started.razorpay_order_id,
        prefill: started.prefill || {},
        notes: started.notes || {},
        theme: { color: '#1457ff' },
        retry: { enabled: false },
        handler: async (response) => {
          try {
            const verified = await Store.api.verifyPayment({
              orderId, token: token || null,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            });
            if (verified && verified.ok) finish({ status: 'paid' });
            else finish({ status: 'pending', message: verified?.message || 'We could not confirm the payment yet. If money was debited it will be confirmed automatically.' });
          } catch (err) {
            finish({ status: 'pending', message: err?.message || 'We could not confirm the payment yet. If money was debited it will be confirmed automatically.' });
          }
        },
        modal: {
          ondismiss: () => finish({ status: 'pending', message: 'Payment window closed. We are checking whether the payment completed. Your cart is saved.' }),
          escape: true,
          confirm_close: true
        }
      });
      rzp.on('payment.failed', (resp) => {
        const desc = resp?.error?.description || 'Razorpay reported a failed payment attempt.';
        // UPI can report a failed attempt and later capture the same transaction.
        // The server webhook/reconciliation grace period decides whether to expire.
        finish({ status: 'pending', message: desc + ' We are verifying the final status. Your cart is saved; please do not pay again yet.' });
      });
      rzp.open();
    } catch (err) {
      finish({ status: 'failed', message: err?.message || 'Could not open the payment window.' });
    }
  });
}
