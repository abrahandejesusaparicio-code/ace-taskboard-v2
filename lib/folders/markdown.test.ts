import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseHtml } from "../html.ts";
import { address, toMarkdown, type Places } from "./markdown.ts";

const places: Places = {
  link: (to) => (to.endsWith("/guia.pdf") ? "Resources/Guía del (taller).pdf" : to),
  picture: (to) => (to?.endsWith("/circuito.png") ? "Resources/Images/circuito.png" : to?.startsWith("https://otra.pa/") ? to : null),
  words: { picture: "imagen", missing: "Imagen que solo se ve en Moodle", watch: (site) => `Ver el video en ${site}` },
};
const md = (html: string) => toMarkdown(parseHtml(html), places);

describe("a teacher's text as Markdown", () => {
  test("paragraphs, marks and line breaks", () => {
    assert.equal(md("<p>Resuelve <strong>todo</strong> con <em>calma</em>.</p><p>Uno<br>dos</p>"), "Resuelve **todo** con *calma*.\n\nUno  \ndos");
    assert.equal(md("<p><b>Nota</b><b>: ojo</b> y <s>no</s> <u>sí</u></p>"), "**Nota: ojo** y ~~no~~ <u>sí</u>");
    assert.equal(md("<p><b><b>uno</b> dos</b></p>"), "**uno dos**");
    assert.equal(md("<p>Usa <code>a*b</code> y <code>`x`</code></p>"), "Usa `a*b` y `` `x` ``");
  });

  test("a mark that Markdown wouldn't take is written the other way", () => {
    assert.equal(md("<p><strong>Entrega: </strong>viernes</p>"), "**Entrega:** viernes");
    assert.equal(md("<p><strong>Entrega:</strong>viernes</p>"), "<strong>Entrega:</strong>viernes");
    assert.equal(md("<p>ver<em>(anexo)</em></p>"), "ver<em>(anexo)</em>");
    assert.equal(md("<p>a<b>b</b>c <b> </b>d</p>"), "a**b**c d");
  });

  test("small letters read well without a viewer", () => {
    assert.equal(md("<p>H<sub>2</sub>SO<sub>4</sub>, 10<sup>-3</sup> y x<sub>max</sub></p>"), "H₂SO₄, 10⁻³ y x<sub>max</sub>");
  });

  test("headings go under the page's own and keep their steps", () => {
    assert.equal(md("<h3>Parte 1</h3><p>a</p><h5>Detalle</h5><h3>Parte 2</h3>"), "### Parte 1\n\na\n\n##### Detalle\n\n### Parte 2");
    assert.equal(md("<h1>Todo</h1><h2>Algo</h2>"), "### Todo\n\n#### Algo");
  });

  test("lists, with what they have inside", () => {
    assert.equal(md("<ol><li>Uno<ul><li>a</li><li>b</li></ul></li><li>Dos</li></ol>"), "1. Uno\n   - a\n   - b\n2. Dos");
    assert.equal(md('<ol start="4"><li><p>Uno</p><p>más</p></li><li>Dos</li></ol>'), "4. Uno\n\n   más\n\n5. Dos");
    assert.equal(md("<blockquote><p>uno</p><p>dos</p></blockquote>"), "> uno\n>\n> dos");
    assert.equal(md("<pre>int x = 1;\n  x++; // *no*</pre>"), "```\nint x = 1;\n  x++; // *no*\n```");
  });

  test("each list keeps its own numbers", () => {
    assert.equal(md("<ol><li>a</li><li>b</li></ol><ol><li>c</li></ol><ol><li>d</li></ol>"), "1. a\n2. b\n\n1) c\n\n1. d");
    assert.equal(md("<ol><li>a</li></ol><p>y</p><ol><li>b</li></ol>"), "1. a\n\ny\n\n1. b");
    assert.equal(md("<p>1. a</p><p>2. b</p><p>2. c</p><p>5. d</p>"), "1. a\n\n2. b\n\n2\\. c\n\n5. d", "as the teacher wrote them");
    assert.equal(md("<ol><li>a</li><li>b</li></ol><p>3. c</p><p>7. d</p>"), "1. a\n2. b\n\n3. c\n\n7\\. d");
    assert.equal(md("<ol><li>a<ol><li>x</li></ol></li></ol><ol><li>b<ol><li>y</li></ol></li></ol>"), "1. a\n   1. x\n\n1) b\n   1. y");
  });

  test("tables keep their columns", () => {
    assert.equal(md("<table><tr><th>Parte</th><th>Puntos</th></tr><tr><td>a|b</td><td><p>10</p><p>o más</p></td></tr></table>"), "| Parte | Puntos |\n| --- | --- |\n| a\\|b | 10<br>o más |");
    assert.equal(md('<table><tr><td colspan="2">Junto</td><td>c</td></tr><tr><td rowspan="2">x</td><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>'), "| Junto |  | c |\n| --- | --- | --- |\n| x | 1 | 2 |\n|  | 3 | 4 |");
    assert.equal(md("<table><tr><td><p>Un cuadro</p><ul><li>con lista</li></ul></td></tr></table>"), "Un cuadro\n\n- con lista", "a frame isn't a table");
  });

  test("files that are here are linked here", () => {
    assert.equal(md('<p>Sigue la <a href="https://m.pa/guia.pdf">guía</a>.</p>'), "Sigue la [guía](Resources/Guía%20del%20%28taller%29.pdf).");
    assert.equal(md('<p><img src="https://m.pa/circuito.png" alt="Circuito [1]"></p>'), "![Circuito  1](Resources/Images/circuito.png)");
    assert.equal(md('<p><img src="https://m.pa/otra.png" alt="Gráfica"><img alt="x"></p>'), "[Imagen que solo se ve en Moodle: Gráfica](https://m.pa/otra.png)*(Imagen que solo se ve en Moodle: x)*");
    assert.equal(md('<p><a href="https://a.pa/x_y">https://a.pa/x_y</a> <a href="https://a.pa/f(x)">f</a></p>'), "<https://a.pa/x_y> [f](https://a.pa/f%28x%29)");
    assert.equal(md('<iframe src="https://www.youtube.com/embed/abc"></iframe>'), "[Ver el video en youtube.com](https://www.youtube.com/watch?v=abc)");
    assert.equal(address("Resources/Año 1 (b).pdf"), "Resources/Año%201%20%28b%29.pdf");
  });

  test("formulas stay formulas", () => {
    assert.equal(md("<p>Halla \\( x_1^2 * y \\) y luego</p><p>$$ \\frac{a}{b} $$</p>"), "Halla $x_1^2 * y$ y luego\n\n$$\\frac{a}{b}$$");
    assert.equal(md("<p>Cuesta $5 o $10; solo $5</p><p>Vale $5</p>"), "Cuesta \\$5 o \\$10; solo \\$5\n\nVale $5");
  });

  test("words are never taken for something else", () => {
    assert.equal(md("<p>2 * 3 * 4, var_x_1, _no_, C:\\dir y a &lt;b&gt; pero 1 &lt; 2</p>"), "2 \\* 3 \\* 4, var_x_1, \\_no\\_, C:\\\\dir y a \\<b> pero 1 < 2");
    assert.equal(md("<p># no es título</p><p>#1 sí</p><p>&gt; ni cita</p><p>uno<br>---</p>"), "\\# no es título\n\n#1 sí\n\n\\> ni cita\n\nuno  \n\\---");
    assert.equal(md("<p>[ver](https://x.pa) y [1]</p><p>&amp;copy; y A&amp;B</p>"), "\\[ver](https://x.pa) y [1]\n\n\\&copy; y A&B");
    assert.equal(md("<p>- lo que él escribió</p><p>1. como lista</p>"), "- lo que él escribió\n\n1. como lista");
  });

  test("nothing runs and nothing is empty", () => {
    assert.equal(md('<script>x</script><p onclick="x">hola</p><p>&nbsp;</p>'), "hola");
    assert.equal(md(""), "");
  });
});
