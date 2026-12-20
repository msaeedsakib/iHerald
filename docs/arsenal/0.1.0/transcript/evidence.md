# Evidence

The user posts today through the Instagram app, the Instagram website or the Facebook Page directly. No other tool or workflow exists. They declined to walk through cases: "how would someone post to normally of course through an Instagram app or Instagram website or Facebook page? that's the only way to post".

## The user's design, as given

> We build a small bun app. Okay, I host it on my VPS with Ferrum Ferrum F-E-R-R-U-M We I hosted like anywhere on a subdomain or something. We put a simple on that authentication in it with passkey when I deploy the app I use a bun run CLI command to get the link to create the pass key and then I can use that passkey in my browser to log into the app. okay what this app does takes gives me a simple interface to add tokens the Facebook tokens okay and then it exposes this MCP shit whichever we are building. and then what it gives it gives tools to agents which can let them upload local files means an agent is this way the this MCP will be hosted on this VPS okay. so this MCP can expose a way to upload the image but in the app in the back end. what it does is that it takes that uploaded image and then it can pass it can host that image or the video on itself it can expose its own app URL and tell give it to Meta to get that video uploaded or some that kind of shit is the solution this is what you were supposed to tell me and I am giving you this fucking idea simple man, simple yagni energy.

## Related, seen in this session
The user's other MCP servers (qosh, infinitrips) already handle local files the same way: a tool returns an upload link, the agent sends the file with curl / HTTP PUT (`create_upload_link`, `files_start_upload`).
