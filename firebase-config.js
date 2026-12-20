/* Firebase Web App configuration for FlexDesk.
   The VAPID key is the public Web Push certificate. Never put a service-account
   private key or private credentials in this file.
*/
(function (root) {
  root.FIREBASE_CONFIG = {
    apiKey: "AIzaSyAoYREWuKYxoTs0xI40a9OMiLGjOqKthbc",
    authDomain: "flexdesk-75cf2.firebaseapp.com",
    projectId: "flexdesk-75cf2",
    storageBucket: "flexdesk-75cf2.firebasestorage.app",
    messagingSenderId: "774629337664",
    appId: "1:774629337664:web:e222098fc517630de00da5",
    measurementId: "G-KE0ZEVY6EC"
  };
  root.FIREBASE_VAPID_KEY = "BIsmVLsTiGBeuibN-Dne4GNc0Ci9zlHUcRvUexXIuFDxpbCOPXAIpevCBdP6c4TEreIlzkHQ_EbKN-MIY-NhjCI";
})(typeof self !== "undefined" ? self : window);
