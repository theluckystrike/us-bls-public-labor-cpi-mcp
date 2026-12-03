# us-bls-public-labor-cpi-mcp

Live US Bureau of Labor Statistics (BLS) public time series over Model Context Protocol (MCP). Economists, payroll planners, compensation teams, and financial analysts can pull CPI-U inflation, unemployment rates, nonfarm payrolls, and custom series comparisons with zero API keys and zero sign-up. It connects right away.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://us-bls-public-labor-cpi-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `get_series_data` | Fetch recent observations for any US BLS public series ID such as `CUSR0000SA0` or `LNS14000000` |
| `get_cpi_inflation` | Pull CPI-U for all items, core, food, energy, or shelter with computed MoM and YoY inflation percentages |
| `get_unemployment_rate` | Pull US U-3 unemployment, U-6 underutilization, or labor force participation rate with monthly and YoY changes |
| `get_nonfarm_payrolls` | Pull US total, private, or manufacturing payrolls and average hourly earnings with net monthly job changes |
| `compare_bls_series` | Compare 2 to 4 BLS time series side by side with latest readings, prior period deltas, and YoY growth |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "us-bls-public-labor-cpi": {
      "url": "https://us-bls-public-labor-cpi-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request queries `api.bls.gov/publicAPI/v1/timeseries/data/` over GET with a polite `User-Agent` header (`mcpstamp-us-bls/1.0 (hello@mcpstamp.com)`) and automatic retry on transient network or 5xx errors. Cloudflare edge caching applies only to HTTP 2xx responses, so upstream faults don't linger in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` down to the SDK version cleanly.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.us-bls-public-labor-cpi-mcp) with hosted commercial servers and priority endpoints.
