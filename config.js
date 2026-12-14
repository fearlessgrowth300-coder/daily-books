// Daybook connection settings.
// 1. In Supabase, open Project Settings > API (or Connect).
// 2. Copy the Project URL and the anon public key, and paste them between the quotes below.
// 3. Save this file, then upload the whole folder to your website host again.
window.DAYBOOK = {
  url: "https://akbgsrblgfnvdzoebarq.supabase.co",
  key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFrYmdzcmJsZ2ZudmR6b2ViYXJxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyNjU5MDAsImV4cCI6MjExMjg0MTkwMH0.ihw0ypU7Dg14RpuFiB2iGktPXFWy5LDYfODXNmTShZY",
  phone: false   // change to true only after you set up text messages in Supabase (Authentication > Sign In / Providers > Phone)
};
