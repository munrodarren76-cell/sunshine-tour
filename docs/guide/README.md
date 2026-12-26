# How to Use the New Web App (the players' guide)

`guide.html` is the players' guide. The app shows it on its own page (`#/guide`), and the PDF for printing (`docs/files/how-to-guide.pdf`) is made from it. The pictures in `img/` are phone screenshots (390 x 700) with made-up player names, because this repository is public.

After changing the app or the guide, make the PDF again from the top folder of the repository:

```
chromium --headless --no-sandbox --no-pdf-header-footer --print-to-pdf=docs/files/how-to-guide.pdf docs/guide/guide.html
```
