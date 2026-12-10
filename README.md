# CUT/ROOM — Editor's Invoicing Desk (`invoice-automation-dashboard`)

Invoicing & transaction desk for freelance video editors with PDF invoice downloads, CSV/Excel client exports, mobile-responsive layout, and n8n webhook automation.

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
```

The production bundle is emitted to `video-editor-invoicing-dashboard/dist`.

## Deploying on Netlify

This repository includes a preconfigured `netlify.toml` and `public/_redirects` for instant Netlify deployment:

1. **Via Git (Recommended)**:
   - Push this repository to GitHub, GitLab, or Bitbucket.
   - In Netlify, click **Add new site → Import an existing project** and select your repository.
   - Netlify automatically detects `netlify.toml`:
     - **Base directory**: `video-editor-invoicing-dashboard`
     - **Build command**: `npm install && npm run build`
     - **Publish directory**: `video-editor-invoicing-dashboard/dist`
   - (Optional) Add environment variable `VITE_N8N_WEBHOOK_URL` in **Site configuration → Environment variables**.

2. **Via Netlify Drop / CLI**:
   - Run `npm run build` locally.
   - Drag and drop the generated `video-editor-invoicing-dashboard/dist` folder onto [app.netlify.com/drop](https://app.netlify.com/drop) or run `npx netlify-cli deploy --prod --dir=video-editor-invoicing-dashboard/dist`.

