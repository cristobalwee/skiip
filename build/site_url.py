"""Write the site's public address into index.html, robots.txt and sitemap.xml.

Usage: python3 build/site_url.py https://example.com
Run it again whenever the address changes.
"""
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent

if len(sys.argv) != 2 or not re.fullmatch(r"https://[\w.-]+(/[\w./-]*)?", sys.argv[1]):
    sys.exit(__doc__)
url = sys.argv[1].rstrip("/") + "/"

page = ROOT / "index.html"
html = page.read_text()
description = re.search(r'<meta name="description" content="([^"]*)"', html).group(1)
app = json.dumps({
    "@context": "https://schema.org",
    "@type": "WebApplication",
    "name": "skiip",
    "url": url,
    "image": f"{url}social/og.jpg",
    "description": description,
    "applicationCategory": "TravelApplication",
    "operatingSystem": "Any",
    "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
}, ensure_ascii=False, indent=2)
block = f"""<!-- site-url: written by build/site_url.py -->
<link rel="canonical" href="{url}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{url}social/og.jpg">
<meta name="twitter:image" content="{url}social/og.jpg">
<script type="application/ld+json">
{app}
</script>
<!-- /site-url -->"""
html, found = re.subn(r"<!-- site-url:.*?<!-- /site-url -->", lambda _: block, html, flags=re.S)
if found != 1:
    sys.exit("index.html is missing its site-url block")
page.write_text(html)

(ROOT / "sitemap.xml").write_text(
    '<?xml version="1.0" encoding="UTF-8"?>\n'
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    f"  <url><loc>{url}</loc></url>\n</urlset>\n"
)
robots = "User-agent: *\nAllow: /\nDisallow: /build/\n"
(ROOT / "robots.txt").write_text(f"{robots}\nSitemap: {url}sitemap.xml\n")
if urlsplit(url).path != "/":
    print("Note: crawlers only read robots.txt from the root of a domain.")
print(f"Site address set to {url}")
