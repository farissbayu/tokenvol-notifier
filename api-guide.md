Here's a clean reference of all the API endpoints you need for your new bot:
Meteora Pool Discovery
Endpoint:
GET https://pool-discovery-api.datapi.meteora.ag/pools
No auth required.
Query params:
page_size=50
timeframe=5m # options: 1m, 5m, 15m, 30m, 1h, 6h, 24h
category=trending # options: trending, new, etc.
filter_by=<encoded> # see filter string below
Filter string (join with &&, then URL-encode):
base_token_has_critical_warnings=false
quote_token_has_critical_warnings=false
base_token_has_high_single_ownership=false
pool_type=dlmm
base_token_market_cap>=150000
base_token_market_cap<=10000000
base_token_holders>=500
volume>=500
tvl>=10000
tvl<=150000
dlmm_bin_step>=80
dlmm_bin_step<=125
fee_active_tvl_ratio>=0.05
base_token_organic_score>=60
quote_token_organic_score>=60
Key response fields (per pool in data.data[]):
pool_address
token_x.address # base token mint
token_x.symbol
token_x.market_cap
token_x.holders # = base_token_holders
token_x.created_at # unix ms, for age calc
token_x.organic_score
volume # pool-level volume for requested timeframe
fee # fees earned in timeframe
tvl
active_tvl
fee_active_tvl_ratio
volatility
dlmm_params.bin_step
pool_price
pool_price_change_pct
Example curl:
curl "https://pool-discovery-api.datapi.meteora.ag/pools?page_size=50&timeframe=5m&category=trending&filter_by=$(python3 -c 'import urllib.parse; print(urllib.parse.quote("base_token_has_critical_warnings=false&&pool_type=dlmm&&base_token_market_cap>=150000&&volume>=500&&tvl>=10000"))')"
GMGN Token Info
Endpoint:
GET https://openapi.gmgn.ai/v1/token/info
Auth: X-APIKEY header required.
Query params:
chain=sol
address=<token_mint>
timestamp=<unix_seconds> # required, current time
client_id=<any_uuid> # required, any unique string
Key response fields (at data.data):
address
symbol
name
holder_count
liquidity
ath_price
trade_fee # fees in SOL (rolling)
total_fee # total lifetime fees in SOL
creation_timestamp # unix seconds

price.volume_1m # token-level volume (ALL venues), 1m window
price.volume_5m # token-level volume, 5m window ← most useful
price.volume_1h
price.volume_6h
price.volume_24h
price.buys_5m
price.sells_5m
price.swaps_5m
price.buy_volume_5m
price.sell_volume_5m
price.price_1m / price_5m / price_1h

stat.top_10_holder_rate
stat.dev_team_hold_rate
stat.bot_degen_rate
stat.fresh_wallet_rate
stat.bundler_trader_amount_rate
stat.rat_trader_amount_rate
sniper_count
Example curl:
curl "https://openapi.gmgn.ai/v1/token/info?chain=sol&address=<MINT>×tamp=$(date +%s)&client_id=test-001" \
 -H "X-APIKEY: <YOUR_GMGN_API_KEY>" \
 -H "Content-Type: application/json"
Response path: response.data.data (double-nested)
Rate limiting:

- Enforce ~2500ms between requests to avoid 429
- On 429, back off exponentially: min(30000, 3000 × 2^attempt)
- On "temporarily banned" response, wait 60s before retry
