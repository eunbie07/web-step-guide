import {initializeAppCheck,ReCaptchaEnterpriseProvider} from '@firebase/app-check';
export function configureCheck(app,key){
  if(!key || globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN)throw Error('Enterprise App Check required');
  initializeAppCheck(app,{provider:new ReCaptchaEnterpriseProvider(key),isTokenAutoRefreshEnabled:false});
}
