import { invokeLineFunction } from '~/services/edgeFunctionClient'

export async function fetchPushPublicKey(liffStore) {
  const data = await invokeLineFunction(liffStore, 'member-profile', { action: 'push-config' })
  return typeof data?.publicKey === 'string' && data.publicKey ? data.publicKey : null
}

export async function savePushSubscription(liffStore, subscription) {
  await invokeLineFunction(liffStore, 'member-profile', { action: 'push-subscribe', subscription })
}

export async function removePushSubscription(liffStore, endpoint) {
  await invokeLineFunction(liffStore, 'member-profile', { action: 'push-unsubscribe', endpoint })
}
