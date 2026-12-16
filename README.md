# 소아 뇌성마비 아카이브 — 암호화 배포본

이 저장소는 **비밀번호로 잠긴 정적 아카이브**입니다. 화면·스타일·스크립트 외에
콘텐츠(치료 정리·논문 요약)와 논문 PDF 는 모두 **AES-256-GCM** 으로 암호화되어 있습니다.

- `data/archive.enc.json` — 아카이브 데이터 (PBKDF2-SHA256 100,000회 → AES-256-GCM)
- `pdfs/<YYYY-MM-DD-pmid>/<name>.pdf.enc` — 논문 PDF 암호문 (논문별 폴더)
- `pdfs/<YYYY-MM-DD-pmid>/<name>-methods.gif.enc` — 연구방법 단계별 도식 GIF 암호문
- `assets/landing-graphic.png` — 첫 화면 일러스트(내용이 담기지 않은 그림)
- 평문 데이터·평문 PDF·평문 GIF 는 이 저장소에 없습니다.

## 열람

https://thakgamja1984-cell.github.io/cp-archive/ 에서 비밀번호를 입력하면 이 브라우저 안에서만
복호화되어 열립니다. 비밀번호는 서버로 전송되지 않으며, 복구 수단은 없습니다.

## 갱신

원본 `cp-archive/` 에서 논문을 추가한 뒤 아래를 실행하면 암호화·배포가 한 번에 끝납니다.

```sh
python3 cp-archive/scripts/publish.py --push
```

---

소아 뇌성마비 재활의 일반 원칙을 정리한 개인 아카이브이며, 개별 아동의 진단·치료를 대신하지 않습니다.
