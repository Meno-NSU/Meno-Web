# Meno-Web

This is the frontend project for Meno. It is built using React and Vite.

## Development Setup

To run the project locally for development:

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the development server:
   ```bash
   npm run dev
   ```

## Production Deployment

This project includes a script to easily build and run the application in the background on your server using PM2 (via `npx`). The application will be served on port `9012`.

1. Make the script executable (if it isn't already):
   ```bash
   chmod +x start.sh
   ```

2. Run the start script:
   ```bash
   ./start.sh
   ```

### Managing the Background Process

The server is managed by PM2, providing process management features. You can use the following commands to manage the server:

- **Check status**: `npx pm2 status`
- **View logs**: `npx pm2 logs meno-web`
- **Stop application**: `npx pm2 stop meno-web`
- **Restart application**: `npx pm2 restart meno-web`
- **Delete application from PM2**: `npx pm2 delete meno-web`

## Code Validation (CI)

This project uses a GitHub Actions CI workflow to validate the codebase. On every push or pull request to the `main` or `master` branches, the CI pipeline automatically:
- Installs dependencies
- Lints the code using ESLint (`npm run lint`)
- Builds the production bundle (`npm run build`)

### Formulas in answers

Chat and both Arena answers support inline `$x^2$` and display `$$x^2$$` math.
Display delimiters can also go on their own lines. Keep single-dollar delimiters
next to the expression, with no spaces inside either end. Escape a literal dollar
as `\$` or put examples in Markdown code. Copying an answer keeps its original TeX.

The Markdown parser uses the tokenizer from `remark-math` to check boundaries
before consuming text. The KaTeX renderer and fonts load on demand. The npm
override keeps the tokenizer on the same patched KaTeX version as the renderer.

### Sources under an answer

The source editor requires the gateway with migration `0021_source_marks`. Deploy the API first.
The editor sends the full list of hidden offsets in the original response to
`PUT /v1/feedback/sources`. Only a confirmed save changes the displayed history.
The editor is available for completed ordinary answers with a completion ID.

[`src/services/siteIcons.json`](src/services/siteIcons.json) maps hostnames to [bundled icons](SITE_ICONS.md).
Unknown sites display a globe. Collapsed groups show up to three distinct icons.
PDF hints come from the path or download parameters. Rendering the list never requests
a favicon or file metadata from a source site.
