# Testnet identities

Public addresses only. The secret keys live in the Stellar CLI's local config
and never enter this repo. Testnet accounts, no real value.

| Alias | Role | Address |
|---|---|---|
| `payeeproof-admin` | deploys and administers the contracts, issues our test USDC | `GDGYBVVEL5XMBH6FDCA2NCGU4J5XG5JP35WLVIKUMBOBEMYMNQHBTIF3` |
| `payeeproof-buyer` | approves and pays invoices | `GAEL5BSXJ62QEZQ6TR7TVSVFCKODT4VAFJTWVCR6ST5PSF4HBCGYEZG2` |
| `payeeproof-agent` | the demo's AI agent, pays for supplier checks | `GBS26HIQ6KS2W3P3KARQVU662DXNTFXHS7AB4XQ33T3YWBYJU5P43KND` |
| `payeeproof-supplier` | legitimate payout address | `GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5` |
| `payeeproof-supplier-new` | where the supplier moves to in the demo (`DEMO_NEW_DESTINATION`) | `GD6ZXMZQO3B5IYYOB6QOBIHKOGNZN7DYJFOSSZFD3WUJ3CHHFT5B4R46` |
| `payeeproof-attacker` | fraudulent payout address (`DEMO_ATTACKER_DESTINATION`) | `GB6JBESSNWES4HL3BHJUCBJWKDQ2BZJHCGHEKKXMEQUYUTIHYLXHADX2` |
