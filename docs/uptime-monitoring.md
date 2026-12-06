# Uptime monitoring (UptimeRobot)

The backend runs on Render's free tier, which **spins the service down after
15 minutes without traffic**. The next request then waits 30–60 s for a cold
start, which makes the admin login and service pages feel broken. That's also
why a Vercel build can fail when it calls the API.

UptimeRobot pings the API every 5 minutes, so it never sits idle long enough to
sleep, and it emails you if the API goes down.

## Endpoint to monitor

```
https://<your-render-service>.onrender.com/health
```

- Responds `200` with `{"success":true,"status":"ok",...}` on GET and HEAD.
- Doesn't depend on the database, so it stays green even if MongoDB has a
  problem. The response still reports `"database": "connected"` or
  `"not connected"`.
- Sends `Cache-Control: no-store`, so every ping reaches the real server.

## Setup (about 5 minutes, free plan)

1. Sign up at https://uptimerobot.com (the free plan allows 50 monitors at a
   5-minute interval).
2. **Add New Monitor** and set:
   - **Monitor type:** HTTP(s)
   - **Friendly name:** ONTO DIGITAL API
   - **URL:** `https://<your-render-service>.onrender.com/health`
   - **Monitoring interval:** 5 minutes (the free plan minimum, well under
     Render's 15-minute idle limit)
   - **Alert contacts:** your email
3. Save. Within a few minutes the monitor should turn **Up**.
4. Optional: open **Advanced settings → Keyword** and set keyword type to
   *exists* with the keyword `"status":"ok"`. A keyword monitor uses GET and
   checks the response body, not just the status code.
5. Optional: add a second monitor for the public site
   (`https://ontodigital.vercel.app`) for downtime alerts only. Vercel doesn't
   sleep, so it doesn't need keep-alive pings.

## Notes

- **Free-tier hours:** Render's free plan includes 750 instance-hours per
  month. One service kept awake 24/7 uses about 744, so this works for **one**
  free web service. A second always-on free service on the same account would
  run out of hours.
- Keep-alive pings count as normal traffic. They don't hit the database or
  Cloudinary, so they cost nothing else.
- Moving to a paid Render instance (which never sleeps) makes the keep-alive
  unnecessary, but keep the monitor for downtime alerts.
