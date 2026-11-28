const {test}=require('node:test'),assert=require('node:assert/strict');
test('FCM payload supports Expo native data, private target validation and duplicate tray replacement',async()=>{
  const {pushMessage,PUSH_EVENTS}=await import('../../dist/notifications/push-policy.js');
  const message=pushMessage({token:'TEST_TOKEN',notificationId:'notification',userId:'user',sessionId:'session',title:'Title',body:'Body',ttlSeconds:1000000}).message;
  assert.deepEqual(JSON.parse(message.data.body),{notificationId:'notification',userId:'user',sessionId:'session'});
  assert.equal(message.android.notification.tag,'notification');assert.equal(message.android.ttl,'86400s');
  assert.equal(message.android.notification.channel_id,'glowme-bookings');assert.equal('bookingId' in message.data,false);
  assert(PUSH_EVENTS.has('BOOKING_REMINDER'));assert(!PUSH_EVENTS.has('CHAT_MESSAGE'));assert(!PUSH_EVENTS.has('BOOKING_CREATED'));
});
test('only UNREGISTERED disables a device; transient errors respect retry-after',async()=>{
  const {fcmFailure}=await import('../../dist/notifications/fcm.service.js');
  assert(fcmFailure(404,{error:{details:[{errorCode:'UNREGISTERED'}]}}).invalidToken);
  assert(!fcmFailure(400,{error:{details:[{errorCode:'INVALID_ARGUMENT'}]}}).invalidToken);
  assert(fcmFailure(429,{},'120').retryable);assert.equal(fcmFailure(429,{},'120').retryAfterMs,120000);
  assert(fcmFailure(503,{}).retryable);assert(!fcmFailure(403,{}).retryable);
});
test('reminder template uses server-owned text and rejects mismatched booking identity',async()=>{
  const {randomUUID}=require('node:crypto'),{notificationTemplate,InvalidNotificationEvent}=await import('../../dist/notifications/notification-template.js');
  const id=randomUUID(),event={eventType:'BOOKING_REMINDER',aggregateId:id,userId:randomUUID(),dedupeKey:'reminder',bookingId:id,changeRequestId:null,payload:{body:'PRIVATE CUSTOMER PHONE'}};
  assert(!JSON.stringify(notificationTemplate(event)).includes('PRIVATE'));assert.throws(()=>notificationTemplate({...event,aggregateId:randomUUID()}),InvalidNotificationEvent);
});
