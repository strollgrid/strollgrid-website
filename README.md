# strollgrid.com

The StrollGrid website, served by GitHub Pages from the `docs/` folder at https://strollgrid.com.

- `docs/` is the website exactly as it's served: the home page, the page for restaurants (`/venues`), Privacy, Terms and the
  not-found page, with their pictures, styles and script. Updates are built by Motomtech and published here.
- `forms/strollgrid-forms.gs` is the Google Apps Script behind the two forms ("Join the list" and "Add your restaurant"). It runs
  in daniel@strollgrid.com's Google account, emails him the answers and sends people who join the list a confirmation. The setup
  steps are at the top of the file. Until its link is set in the website, the forms only show their answers and send nothing.
- DNS is on Cloudflare: strollgrid.com points to GitHub Pages (four A and four AAAA records) and www.strollgrid.com is a CNAME to
  strollgrid.github.io. The email records (Google Workspace) are separate and unchanged.

Search engines are kept out for now (`docs/robots.txt`).
