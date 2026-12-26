# How to Use the New Web App (the players' guide)

`guide.html` is the source of the PDF that opens from the front page (`docs/files/how-to-guide.pdf`). The pictures in `img/` are phone screenshots (390 x 700) with made-up player names, because this repository is public.

After changing the app or the guide, make the PDF again from the top folder of the repository:

```
chromium --headless --no-sandbox --no-pdf-header-footer --print-to-pdf=docs/files/how-to-guide.pdf guide/guide.html
```
