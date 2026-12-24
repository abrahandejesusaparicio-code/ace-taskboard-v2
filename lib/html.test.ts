import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseHtml, plainText, type HtmlNode } from "./html.ts";

/** The tree on one line: p[text b[strong]] */
const show = (nodes: HtmlNode[]): string => nodes.map((n) => (typeof n === "string" ? n : `${n.tag}${n.to ? `(${n.to})` : ""}[${show(n.children)}]`)).join("");
const seen = (html: string) => show(parseHtml(html));

describe("a teacher's text", () => {
  test("paragraphs, headings, lists and marks", () => {
    assert.equal(seen("<h3>Taller</h3><p>Resuelve <strong>todo</strong>.</p><ul><li>Uno</li><li>Dos</li></ul>"), "h[Taller]p[Resuelve b[todo].]ul[li[Uno]li[Dos]]");
    assert.equal(parseHtml("<h4>x</h4>")[0].level, 4);
    assert.equal(seen("x<sub>1</sub> y<sup>2</sup> <em>z</em><u>w</u>"), "p[xsub[1] ysup[2] i[z]u[w]]");
  });

  test("a list inside an item stays inside it", () => {
    assert.equal(seen("<ol><li>Uno<ul><li>a</li><li>b</li></ul></li><li>Dos</li></ol>"), "ol[li[Unoul[li[a]li[b]]]li[Dos]]");
    assert.deepEqual(["4", "61", "0", "1", "x"].map((n) => parseHtml(`<ol start="${n}"><li>x</li></ol>`)[0].start), [4, 61, 0, undefined, undefined]);
  });

  test("what Word leaves behind is gone", () => {
    assert.equal(seen('<p class="MsoNormal"><span lang="ES">Hola&nbsp;&nbsp; <o:p></o:p></span></p><p>&nbsp;</p><p><br></p><div><div><p>Chao</p></div></div>'), "p[Hola]p[Chao]");
    assert.equal(seen("<p><br>uno<br><br><br><br>dos<br></p>"), "p[unobr[]br[]dos]");
    assert.equal(seen("<div>uno</div><div>dos</div>"), "p[uno]p[dos]");
    assert.equal(seen("  \n <p> </p> "), "");
  });

  test("marks around blocks end up inside them", () => {
    assert.equal(seen("<b><p>uno</p><p>dos</p></b> tres"), "p[b[uno]]p[b[dos]]p[tres]");
    assert.equal(seen('<a href="https://x.pa/"><div>ver</div></a>'), "p[a(https://x.pa/)[ver]]");
  });

  test("tables keep their columns", () => {
    assert.equal(seen("<table><thead><tr><th>Parte</th><th>Puntos</th></tr></thead><tbody><tr><td></td><td><p>10</p></td></tr></tbody></table>"), "table[row[head[Parte]head[Puntos]]row[cell[]cell[10]]]");
    assert.equal(parseHtml('<table><tr><td colspan="2">x</td></tr></table>')[0].children.map((r) => typeof r !== "string" && typeof r.children[0] !== "string" && r.children[0].cols)[0], 2);
  });

  test("tags left open don't swallow the rest", () => {
    // A bold nobody closed goes on in the next paragraph, as in a browser.
    assert.equal(seen("<ul><li>uno<li>dos</ul><p>tres <b>cuatro<p>cinco"), "ul[li[uno]li[dos]]p[tres b[cuatro]]p[b[cinco]]");
    assert.equal(seen("<li>suelto</li>"), "ul[li[suelto]]");
    assert.equal(seen("<td>suelta</td>"), "table[row[cell[suelta]]]");
    assert.equal(seen("</p></ul></table>hola"), "p[hola]");
    assert.equal(plainText(parseHtml(`${"<ul><li>".repeat(5000)}fondo`)).trim(), "fondo");
  });
});

describe("what a text can't do", () => {
  test("nothing that runs gets through, nor what is inside", () => {
    for (const html of ["<script>alert(1)</script>", "<style>p{}</style>", "<svg onload=alert(1)><script>1</script></svg>", "<object data=x>a</object>", "<noscript><img src=x></noscript>", "<template><p>x</p></template>", "<button onclick=x>Enviar</button>"]) assert.equal(seen(html), "", html);
    assert.equal(seen('<p onclick="x()" style="position:fixed">hola</p>'), "p[hola]");
    assert.equal(seen("<script>a</script><p>después</p>"), "p[después]");
  });

  test("links go only to pages and mail", () => {
    assert.equal(seen('<a href="https://a.pa/x?y=1&amp;z=2">sí</a>'), "p[a(https://a.pa/x?y=1&z=2)[sí]]");
    assert.equal(seen('<a href="mailto:profe@a.pa">correo</a>'), "p[a(mailto:profe@a.pa)[correo]]");
    for (const no of ["javascript:alert(1)", " java\nscript:alert(1)", "data:text/html,x", "file:///etc/passwd", "vbscript:x", "tel:1", ""]) assert.equal(seen(`<a href="${no}">texto</a>`), no ? "p[texto]" : "p[texto]", no);
    assert.equal(seen('<a href="/mod/assign/view.php?id=1">otra</a>'), "p[a(https://moodle.ulatina.edu.pa/mod/assign/view.php?id=1)[otra]]");
  });

  test("pictures come from a page or are inside the text", () => {
    assert.equal(seen('<img src="https://moodle.ulatina.edu.pa/webservice/pluginfile.php/1/a%20b.png" alt="Circuito">'), "p[img(https://moodle.ulatina.edu.pa/webservice/pluginfile.php/1/a%20b.png)[]]");
    assert.equal(seen('<img src="data:image/png;base64,AAAA">'), "p[img(data:image/png;base64,AAAA)[]]");
    // Not shown, but its place stays: the student has to know that something is missing.
    for (const no of ['<img src="data:image/svg+xml;base64,AAAA">', '<img src="javascript:1">', "<img>", '<img src="">']) assert.equal(seen(no), "p[img[]]", no);
  });

  test("a video becomes a link to its page", () => {
    assert.equal(seen('<iframe src="https://www.youtube.com/embed/abc_12-3?rel=0" allowfullscreen></iframe>'), "p[media(https://www.youtube.com/watch?v=abc_12-3)[]]");
    assert.equal(seen('<video controls><source src="https://a.pa/v.mp4"><source src="https://a.pa/v.webm">Tu navegador no puede</video> fin'), "p[media(https://a.pa/v.mp4)[] fin]");
    assert.equal(seen('<iframe src="javascript:alert(1)"></iframe>'), "");
  });
});
