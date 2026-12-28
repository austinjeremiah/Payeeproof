# PAYEEPROOF — testnet transaction log

Every demo-relevant transaction, newest first. Copy hashes here as you go;
the README's verification section is built from this file.

| When (UTC) | What | Tx hash | Explorer |
|---|---|---|---|
| 2026-12-28 18:43 | Policy refuses a $50,000 invoice, `AMOUNT_OVER_POLICY` | `16510c100b1f702577af42ec9739bb0aaa88ea91416df15ab5d94ad660e434dd` | [view](https://stellar.expert/explorer/testnet/tx/16510c100b1f702577af42ec9739bb0aaa88ea91416df15ab5d94ad660e434dd) |
| 2026-12-28 18:43 | **Policy refuses the tampered invoice, `BENEFICIARY_MISMATCH`** | `dcf9f31bf3c4f982e6f9d9faae916ab339b8a94656b2eae5177314e5c3d456e3` | [view](https://stellar.expert/explorer/testnet/tx/dcf9f31bf3c4f982e6f9d9faae916ab339b8a94656b2eae5177314e5c3d456e3) |
| 2026-12-28 18:43 | **Policy allows the clean $5,000 invoice** | `2579f29c06ed7cf4f872b186c52182e164ca35f4f33c4e9930837be0e7415675` | [view](https://stellar.expert/explorer/testnet/tx/2579f29c06ed7cf4f872b186c52182e164ca35f4f33c4e9930837be0e7415675) |
| 2026-12-28 18:42 | Set supplier policy: 10,000 USDC limit, no cooldown | `2d7407c38a3f340bbe90f9e78ed7ab2052f9f3048ba9c793756226a11903c73c` | [view](https://stellar.expert/explorer/testnet/tx/2d7407c38a3f340bbe90f9e78ed7ab2052f9f3048ba9c793756226a11903c73c) |
| 2026-12-28 18:42 | Deploy `payment_policy` (`CD2HK3VMCFZFCKYA746BSBOLR5APDNF2VAZSBV5P3FQYR4XQAT5CZ2EC`) | `9d742e3ea7f5daf2687a7b2b8b1d404dc82190e8f02505b1d5e3a20595018f2b` | [view](https://stellar.expert/explorer/testnet/tx/9d742e3ea7f5daf2687a7b2b8b1d404dc82190e8f02505b1d5e3a20595018f2b) |
| 2026-12-28 18:40 | Submit the tampered copy, attacker's payout address | `77aa84064242097b2e32710d8f86950797eb5d68c3d34af15f8995f45e46b918` | [view](https://stellar.expert/explorer/testnet/tx/77aa84064242097b2e32710d8f86950797eb5d68c3d34af15f8995f45e46b918) |
| 2026-12-28 18:39 | Submit a clean $5,000 invoice | `a81b01a3de103752da03eb752c8a6844b976ddf0fadbbe7d58548d79b0f1852d` | [view](https://stellar.expert/explorer/testnet/tx/a81b01a3de103752da03eb752c8a6844b976ddf0fadbbe7d58548d79b0f1852d) |
| 2026-12-28 18:38 | Deploy `invoice_registry` (`CALSLVWT3QOFYQDSEKO3Z3DJKGIEOVE6KZ764ZRWR5EAEL4XXV7ALMZR`) | `5fbe8b174b93aa0737978a272b55bd8d7781e7fedf7ace6b0b84ea7ab57f7a1b` | [view](https://stellar.expert/explorer/testnet/tx/5fbe8b174b93aa0737978a272b55bd8d7781e7fedf7ace6b0b84ea7ab57f7a1b) |
| 2026-12-28 18:30 | **Buyer approves the payout address change** | `0439c44892cc6a1dd415ab47592ebd3800785091099078a152a60e23343d87ea` | [view](https://stellar.expert/explorer/testnet/tx/0439c44892cc6a1dd415ab47592ebd3800785091099078a152a60e23343d87ea) |
| 2026-12-28 18:30 | **Payout address change signed with ML-DSA-65, verified on-chain** | `d39d4f09fda46084844532e3fa12ac1ccc125d44756b3940654283523439c890` | [view](https://stellar.expert/explorer/testnet/tx/d39d4f09fda46084844532e3fa12ac1ccc125d44756b3940654283523439c890) |
| 2026-12-28 18:29 | Register "A5 live check" supplier | `1cacbe9684b15ae75ca628c79539acba4ef7774baddbe6056b8f762326be9fc4` | [view](https://stellar.expert/explorer/testnet/tx/1cacbe9684b15ae75ca628c79539acba4ef7774baddbe6056b8f762326be9fc4) |
| 2026-12-28 18:29 | Set buyer as approver | `7c26590637e62a1b20565cbb811ca6ed9d4bf3aab4deca093997f3bac6aeabb2` | [view](https://stellar.expert/explorer/testnet/tx/7c26590637e62a1b20565cbb811ca6ed9d4bf3aab4deca093997f3bac6aeabb2) |
| 2026-12-28 18:29 | Deploy `supplier_registry` with signed changes (`CANOP25BVDFCRGCVPN27YZEMXA4QA4FH5WQAFDS5RGPYCMATK47K54LD`) | `b0758be95a4ae5298b0a148876994c8acef843623968b3f5637a66a9d560634f` | [view](https://stellar.expert/explorer/testnet/tx/b0758be95a4ae5298b0a148876994c8acef843623968b3f5637a66a9d560634f) |
| 2026-12-28 18:28 | Upload `supplier_registry` wasm | `d452f1515209757f3f56b8db0ccf5c493fb6bccdd1cce782209019e804600fcd` | [view](https://stellar.expert/explorer/testnet/tx/d452f1515209757f3f56b8db0ccf5c493fb6bccdd1cce782209019e804600fcd) |
| 2026-12-28 18:20 | Register smoke-test supplier | `878782e1626850250af8074d0fbe50891a3a87ccfcfa01f6bb31f5bb3ef246b0` | [view](https://stellar.expert/explorer/testnet/tx/878782e1626850250af8074d0fbe50891a3a87ccfcfa01f6bb31f5bb3ef246b0) |
| 2026-12-28 18:20 | Set buyer as approver | `14d0edfea2f710e0ccf4cbb2a90fe02e002aa09369a79fdd26203f354b4c3937` | [view](https://stellar.expert/explorer/testnet/tx/14d0edfea2f710e0ccf4cbb2a90fe02e002aa09369a79fdd26203f354b4c3937) |
| 2026-12-28 18:19 | Deploy first `supplier_registry`, since replaced (`CCTEZ3JMO66LAWDRSED4J3GYDUL265Y5475VY62HW5FIGICFWYEXLIBA`) | `03f8b4d51ef81f8e42b40d851d13c47c4a418ff4eb7dc5692f69fe9ce5d259b2` | [view](https://stellar.expert/explorer/testnet/tx/03f8b4d51ef81f8e42b40d851d13c47c4a418ff4eb7dc5692f69fe9ce5d259b2) |
| 2026-12-28 18:19 | Upload `supplier_registry` wasm | `9c69866282ca5e03075a2de36ea0bb3b395d5e9d9b87d56d05c5fd727003e2b5` | [view](https://stellar.expert/explorer/testnet/tx/9c69866282ca5e03075a2de36ea0bb3b395d5e9d9b87d56d05c5fd727003e2b5) |
