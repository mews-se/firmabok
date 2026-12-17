# MCP-verktygens kända begränsningar

MCP-servern bokför med samma motor som webben, men flera verktyg tar
emot färre uppgifter än motsvarande dialog och klarar därför inte alla
fall. Här står det som gäller betalningar och krediteringar, och hur
samma sak görs i webben. Allt som inte nämns fungerar likadant i båda.

## Markera kundfaktura som betald

`gnubok_mark_invoice_as_paid` bokför samma rader som betalningsdialogen
föreslår: med öresavrundning på 3740, och under kontantmetoden intäkt
och moms mot 1930. Utan `amount` registreras det som återstår, och så
länge inget är betalt det avrundade "Att betala" från fakturan. Med
`amount` registreras en delbetalning eller en överbetalning, se nästa
avsnitt. Fakturan ska ha status skickad, förfallen eller delvis betald.

Skillnader mot webben:

- **Raderna går inte att ändra.** I dialogen kan raderna justeras
  innan de bokförs, t.ex. ett annat bankkonto än 1930. Via MCP bokförs
  förslaget som det är. Förslaget visas på Granskning innan du godkänner
  det, och räknas om från fakturan när det godkänns.
- **Utländsk valuta och ROT/RUT-avdrag:** sådana fakturor tar inget
  `amount` och bokförs alltid med hela det återstående beloppet.
  Utländsk valuta bokförs till fakturans kurs, utan kursdifferens. I
  webben kan raderna justeras innan de bokförs, men rader som
  sammanlagt överstiger det återstående beloppet räknat i fakturans
  kurs nekas. En kursvinst får därför bokföras som en egen verifikation.
- **Datumet sätts när förslaget läggs.** Utan `payment_date` blir det
  dagens datum i Sverige, och det ändras inte när förslaget godkänns.
  Ange därför datumet när betalningen inte kom i dag.

## Delbetalning och överbetalning

Gäller fakturor i svenska kronor utan ROT/RUT-avdrag. Via MCP anges
beloppet i `amount`, i webben i betalningsdialogen på fakturan:

- **Kundfaktura** (Markera som betald): ange beloppet i fältet
  *Inbetalt belopp*. Under kontantmetoden bokför varje inbetalning sin
  andel av intäkt och moms, och den sista tar exakt resten. Fattas
  mindre än 1 kr blir fakturan fullt betald och skillnaden bokförs på
  3740. Betalar kunden 1 kr eller mer för mycket bokförs överskottet
  under kontantmetoden som förskott från kund på 2420, utan moms. Under
  faktureringsmetoden nekas överbetalningen.
- **Leverantörsfaktura** (Markera betald): bara i webben, se
  Leverantörsfakturor nedan. Ange beloppet i fältet *Belopp att
  betala*. Registrera högst det som återstår (under kontantmetoden
  nekas ett större belopp) och bokför resten separat som en fordran på
  leverantören.

Fakturor i utländsk valuta och kundfakturor med ROT/RUT-avdrag kan inte
delbetalas under kontantmetoden, varken via MCP eller i webben. Ta emot
hela beloppet i en betalning eller bokför betalningen manuellt som
verifikation.

En manuell verifikation kopplas till fakturan med
`gnubok_link_invoice_to_voucher`, så blir fakturan delvis betald. Under
kontantmetoden räknas andelen intäkt och moms då ut för hand, och
kopplingen kontrollerar bara beloppet som debiteras 19xx (under
faktureringsmetoden det som krediteras 1510), inte resten av
verifikationen. Makuleras eller raderas en kopplad verifikation senare
står betalningen kvar på fakturan, oavsett om det görs via MCP eller i
webben.

## Leverantörsfakturor

- **Betalning:** inget MCP-verktyg markerar en leverantörsfaktura som
  betald. `gnubok_link_supplier_invoice_to_voucher` kopplar bara
  verifikationer som debiterar leverantörsskuld (244x). Det fungerar
  under faktureringsmetoden, men en betalning under kontantmetoden
  debiterar aldrig 244x. Under kontantmetoden registreras
  leverantörsbetalningar därför bara i webben, med **Markera betald**
  på leverantörsfakturan, även om `gnubok_approve_supplier_invoice`
  föreslår kopplingen som nästa steg.
- **Kreditering av delbetald faktura:** under kontantmetoden nekas
  krediteringen både via MCP och i webben, eftersom bara de betalda
  delarna är bokförda. Betala resten först och kreditera sedan, eller
  bokför krediteringen manuellt som verifikation.
- En delbetald **kundfaktura** går inte att kreditera, varken via MCP
  eller i webben.

## Felmeddelanden

- MCP-verktygen svarar med vanlig text utan felkod, delvis på engelska,
  t.ex. `Invoice not found`. Webbens felmeddelanden är på svenska.
- Ett förslag som nekas först när det godkänns bokför ingenting. Under
  Granskning → Historik står det som *Misslyckades*, med felet i
  raden under.
