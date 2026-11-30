// Use as site/review-config.js in the Hosting deployment directory.
// Supply the reviewer Firebase web app configuration and the public reCAPTCHA Enterprise site key.
globalThis.webStepGuideReviewerConfig = {
  apiKey: 'REVIEWER_FIREBASE_WEB_API_KEY',
  appId: 'REVIEWER_FIREBASE_WEB_APP_ID',
  projectId: 'REVIEWER_FIREBASE_PROJECT_ID',
  cloudModel: 'REVIEWER_GEMINI_MODEL_ID',
  siteKey: 'REVIEWER_RECAPTCHA_ENTERPRISE_SITE_KEY'
};
