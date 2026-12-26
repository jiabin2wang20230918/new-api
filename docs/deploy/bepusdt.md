# BEpusdt USDT payments (TRC20 / BSC / Solana)

new-api can accept USDT through a self-hosted [BEpusdt](https://github.com/v03413/bepusdt)
instance. BEpusdt watches your own wallet addresses on chain; new-api creates
orders through its Epusdt-compatible API and credits the balance when BEpusdt
reports the payment.

```
browser ──► new-api ──POST /api/v1/order/create-transaction──► bepusdt:8080
                ▲                                                    │
                └──── POST /api/user/bepusdt/notify (signed) ────────┘
```

| Network | `trade_type`  |
| ------- | ------------- |
| TRON    | `usdt.trc20`  |
| BSC     | `usdt.bep20`  |
| Solana  | `usdt.solana` |

## 1. Run BEpusdt on the new-api Docker network

BEpusdt joins the network that the new-api container already uses, so new-api
reaches it at `http://bepusdt:8080` and the API is never published publicly.

```bash
# Find the network new-api is attached to (for example new-api_new-api-network)
docker inspect new-api --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}'

sudo mkdir -p /opt/bepusdt
NEW_API_NETWORK=new-api_new-api-network \
  docker compose -f docs/deploy/docker-compose.bepusdt.yml up -d

docker logs -f bepusdt
```

The template (`docs/deploy/docker-compose.bepusdt.yml`):

- runs `v03413/bepusdt:latest` as container `bepusdt`;
- keeps its SQLite database in `/opt/bepusdt` (mounted at `/var/lib/bepusdt`) — back this directory up;
- binds port 8080 to `127.0.0.1` only. Do not open 8080 in the firewall.

Check that new-api can reach it:

```bash
docker exec new-api wget -qO- http://bepusdt:8080/ >/dev/null && echo reachable
```

## 2. Set up BEpusdt

Open the admin panel through an SSH tunnel from your workstation:

```bash
ssh -L 8080:127.0.0.1:8080 root@<vps>
# then browse http://127.0.0.1:8080
```

Checklist:

1. **Admin account** — sign in with the initial credentials your BEpusdt
   version prints in `docker logs bepusdt` (or documents in its README), then
   change the password immediately.
2. **Wallet addresses** — add a receiving address for each network you will
   enable: a TRON address for `usdt.trc20`, a BSC address for `usdt.bep20`, and a
   Solana address for `usdt.solana`. Use addresses you control; BEpusdt only
   needs the public address.
3. **TRON** — enter a [TronGrid](https://www.trongrid.io/) API key so TRC20
   transfers are detected reliably.
4. **BSC and Solana** — set RPC endpoints for both networks (a dedicated
   provider is more reliable than public endpoints).
5. **Rate** — check the USDT/CNY rate settings; the USDT amount of each order is
   derived from the CNY amount new-api sends.
6. **API token** — copy the API token (the Epusdt-compatible auth token). It
   signs every request and notification.

## 3. Configure new-api

In **System Settings → Billing → Payment Gateway → Payment channels**:

1. Turn on **BEpusdt USDT payments**.
2. **API URL**: `http://bepusdt:8080`
3. **API token**: paste the token from step 2.6. It is stored server-side and
   never shown again; leave the field empty later to keep it.
4. **Notify URL override**: optional. When empty, new-api uses
   `<ServerAddress>/api/user/bepusdt/notify` (or the custom callback address).
   To keep notifications on the Docker network, set
   `http://new-api:3000/api/user/bepusdt/notify`.
5. Enable the networks you configured wallets for (TRC20 / BSC / Solana) and set
   the display name, amount range (CNY, `0` = no limit), whether to hide the
   channel when the amount is out of range, and the fee policy.
6. Click **Save payment channels**.

Payment compliance must be confirmed in the same page before any channel is
offered to users.

## 4. Verify

1. As a user, open **Wallet**, enter an amount and choose a USDT channel.
2. The checkout shows the network, a QR code of the receiving address, the exact
   USDT amount and a countdown. Transfer exactly that amount on that network.
3. Within a minute or two BEpusdt reports the payment, the checkout switches to
   "Payment received" and the balance is credited.
4. Orders BEpusdt reports as expired are marked `expired` in the order history.

## Notes

- Notifications are verified with the BEpusdt MD5 signature and the API token;
  invalid signatures are rejected with HTTP 403. Paid notifications are only
  credited when the amount matches the order, and duplicate notifications never
  credit twice.
- The credited quota is always the requested top-up amount. A
  `customer_surcharge` fee is added to what the buyer pays, not to the quota.
- Keep `/opt/bepusdt` backed up: it holds the order and wallet state.
