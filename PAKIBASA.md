# Mga bagong features: Matching, Chat + Voice, "Already Claimed"

## Paano i-install
1. Kopyahin ang laman ng folder na ito sa project mo (papalitan ang mga file na may parehong pangalan, `.env` mo ay hindi apektado).
2. Sa database (`found_it`), i-run ang `sql/migrations/013_match_chat.sql`
   (kung hindi pa na-run dati, i-run muna ang `010_item_matches.sql`).
3. I-restart ang server. Walang bagong npm package.
4. Optional: `VOICE_UPLOAD_DIR` sa `.env` (default: `private-uploads/voice`).

## Ano ang bago
- **Matching, dalawang direksyon**: kapag may bagong *lost* O *found* na na-publish (na-approve ng admin, o ni-post ng staff), hinahanap ng system ang tugma sa kabilang uri (same category, magkalapit na petsa, parehong salita/lugar).
  Naaabisuhan ang magkabilang panig (notification + email), at lumalabas ang "Possible matches" sa item page.
- **Usapan ng match** (`/matches/:id`): message box + voice message (record sa browser, hanggang 2 min). Para lang sa may-ari ng lost, nakakita, at staff. Auto-refresh bawat 6 segundo.
- **Already Claimed**: kapag na-approve ang claim o naibigay na ang item, makikita ito ng estudyante sa board, sa detail page, at sa match list na may label na "Already Claimed" (at sarado na ang chat). Hindi na rin 404 ang item na iyon.
  Ang staff ay nakikita pa rin ang eksaktong status (Claimed / Returned).

## Paano subukan
1. Mag-login bilang Student A, mag-post ng lost "Black wallet" (Wallet, Library).
2. Bilang Student B, mag-post ng found "Black leather wallet" (Wallet, Library). I-approve bilang admin.
3. Dapat may notification si A at B, at "Possible matches" sa item page ni A (at ni B) na may "Open conversation".
4. Mag-chat at mag-send ng voice (kailangan ng HTTPS o localhost para sa microphone).
5. I-approve ang claim ni A bilang admin: makikita na ang "Already Claimed" at sarado na ang chat.

## Mga dapat tandaan
- Ang microphone ay gumagana lang sa `https://` o `localhost`.
- Ang voice files ay nasa private folder, hindi sa `public`; makikinig lang ang kasali sa usapan.
- Ang mga match ay nagagawa lang sa mga report na na-publish **simula ngayon**; ang mga lumang report ay hindi pa nahahanap.
