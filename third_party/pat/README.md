# Pat and wl2k-go: upstream of WIFILT's PAT mail client

PAT is WIFILT's Winlink-compatible mail client (the PAT MAIL section of a
modem page; over OHF in `/ohf.html`). It is a
hand-written JavaScript port of parts of two MIT-licensed Go projects by
Martin Hebnes Pedersen (LA5NTA). **It is not Pat**: it is a smaller client
that borrows Pat's protocol code, credits it, and uses the name to say where
it comes from. Pat itself is at https://getpat.io.

```
wl2k-go  https://github.com/la5nta/wl2k-go  commit efde6fbcb7bc8d6519fd8018ec544c793d4ef48d (2025-10-30)  MIT
pat      https://github.com/la5nta/pat      commit 2ad31e8fc1f1748ac1b00cac9d88da54e3e0efe2 (2026-11-01)  MIT
```

Nothing from either tree is compiled or shipped. The port is checked against
wl2k-go's own test vectors, so a checkout is needed only to run those tests:

```sh
git clone https://github.com/la5nta/wl2k-go
cd wl2k-go && git checkout efde6fbcb7bc8d6519fd8018ec544c793d4ef48d
```

Put the checkout at `wl2k-go/` in the repository root (it is gitignored), or
point `WL2K_DIR` at it. Then:

```sh
node tools/pat-b2f-test.js                     # LZHUF, secure login, words, messages, CMS transcripts, P2P
node tools/ohf-pat-test.js                     # two PAT clients over simulated OHF link engines
node tools/ohf-page-smoke.js                   # the OHF page's PAT MAIL in a browser, against a modulated station
```

## What is ported

| upstream | in |
|---|---|
| `wl2k-go/lzhuf/{lzhuf,reader,writer,crc}.go` | `data/pat-lzhuf.js`: LZHUF with the B2 CRC16, encoder bit-exact |
| `wl2k-go/fbb/{wl2k,handshake,b2f,proposal}.go` | `data/pat-b2f.js` `Session`: handshake, SID, `;FW`/`;PQ`/`;PR`/`;PM`, proposal blocks and checksums, SOH/STX/EOT transfer, both roles |
| `wl2k-go/fbb/{message,header,message_body,mid}.go` | `data/pat-b2f.js`: message structure, header order, RFC 2047 words, addresses, dates |
| `wl2k-go/fbb/secure.go` | `data/pat-b2f.js` `secureLoginResponse` |
| `wl2k-go/mailbox` (`GetOutbound`, `GetInboundAnswer` rules) | `data/pat-b2f.js` `deliverable()` and the page's answer callback |

Differences from upstream:

- The session is event-driven: the page feeds it link bytes and it writes
  through a callback. There is no `net.Conn`.
- Message IDs are 12 random base32 characters. Upstream uses an MD5 of the
  time and callsign; the result only has to be unique.
- A body or subject that ISO-8859-1 cannot hold (Czech, for one) goes as
  UTF-8 and says so in `Content-Type` or the encoded word. Upstream always
  uses ISO-8859-1.
- Data blocks are 250 bytes, paclink-unix's size. Upstream uses 125 to suit
  AX.25 paclen 128; an ARQ modem link has no such limit.
- No gzip proposals (`FD`, upstream's `GZIP_EXPERIMENT`), no offsets on
  receive, no robust-mode switching (the modem adapts its own speed).
- The client identifies itself in the SID as `WIFILT`, not as Pat.

## Not ported, and why

- Pat's Winlink API access key (`internal/cmsapi/api.go`). WDT issued it for
  Pat. PAT does not use it (docs/pat-implementation.md, Decisions).
- Pat's forms engine and the Winlink Standard Templates it downloads. Those
  templates are WDT's and are not open source. PAT's forms are its own.
- Transports other than the page's own modem link (telnet, AX.25, ARDOP,
  PACTOR), rig control,
  the scheduler and the CLI.

## Origins of upstream code that PAT inherits

- **LZHUF.** wl2k-go's `lzhuf` is a Go port of `lzhuf.c` from JNOS 2, used
  with permission of its maintainer (wl2k-go `lzhuf/COPYRIGHT`). `lzhuf.c` is
  by Haruhiko Okumura (LZSS) and Haruyasu Yoshizaki (adaptive Huffman), with
  an English edit by Kenji Rikitake. Its authors license it "Use, distribute,
  and modify this program freely". The LZH patent that note mentions (US
  4,906,991) expired long ago.
- **Secure login salt.** wl2k-go took the 64-byte salt and the response
  algorithm from paclink-unix (GPLv2). It is a constant the Winlink system
  requires for interoperability, not expressive code. PAT has it from wl2k-go.
