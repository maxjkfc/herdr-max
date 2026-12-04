// How notifications look. Anything can post one with notify({ title, body,
// level, icon, action }); replace this mod to restyle them all. Click to
// run its action (e.g. go to the agent) and dismiss it.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme } from "herdr";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
const GLYPH = { error: "!", warning: "!", success: "✓", info: "i" };

export default class Toast extends View {
  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const level = p.level ?? "info";
    const tone = t[DOT[level] ?? "accent"];
    // A machine that needs a login says so in one fixed sentence; show the command with a Copy button.
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    // A toast the app sizes to its text (fitHeight) shows every line; otherwise one truncated line each.
    const text = (value) =>
      p.fitHeight
        ? div().child(value)
        : div().truncate().child(typeof value === "string" ? value.split("\n", 1)[0] : value);

    return h_flex()
      .id("toast")
      .when(p.fitHeight, (el) => el.w_full().min_h(70).flex_none())
      .when(!p.fitHeight, (el) => el.size_full())
      .items_center()
      .bg(t.popover)
      .rounded(10)
      .border_1()
      .border_color(tone)
      .overflow_hidden()
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      // Thick accent strip on the left, coloured by level.
      .child(div().w(5).flex_none().bg(tone).when(p.fitHeight, (el) => el.self_stretch()).when(!p.fitHeight, (el) => el.h_full()))
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .when(!p.fitHeight, (el) => el.h_full())
          .when(p.fitHeight, (el) => el.py(12))
          .px(14)
          .gap(12)
          .items_center()
          .overflow_hidden()
          .child(
            p.icon
              ? image(p.icon).w(26).h(26).flex_none()
              : div()
                  .size(26)
                  .rounded(13)
                  .flex_none()
                  .flex()
                  .items_center()
                  .justify_center()
                  .bg(tone)
                  .text_size(15)
                  .font_bold()
                  .text_color(t.background)
                  .child(GLYPH[level] ?? "i"),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .overflow_hidden()
              .gap(2)
              .child(
                text(login ? `${login[1]} needs a login: run` : p.title ?? "")
                  .font_bold()
                  .text_size(15)
                  .text_color(t.foreground),
              )
              .when(!login && Boolean(p.body), (el) =>
                el.child(text(p.body).text_size(13).text_color(t.muted)),
              )
              .when(Boolean(login), (el) =>
                el.child(
                  h_flex()
                    .gap(8)
                    .items_center()
                    .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(13).text_color(t.muted).child(command))
                    .child(
                      div()
                        .id("toast-login-copy")
                        .flex_none()
                        .px(8)
                        .py(3)
                        .rounded(4)
                        .bg(t.raised)
                        .text_size(12)
                        .text_color(t.foreground)
                        .cursor_pointer()
                        .hover((s) => s.bg(t.hover))
                        .on_click((_e, cx) => {
                          cx.stop_propagation();
                          cx.write_to_clipboard(command);
                          this.copied = true;
                          cx.notify();
                        })
                        .child(this.copied ? "Copied" : "Copy"),
                    ),
                ),
              ),
          ),
      );
  }
}
