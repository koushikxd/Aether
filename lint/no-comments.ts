const DIRECTIVE =
  /^\s*(?:(?:eslint|oxlint)-(?:disable|enable)|@ts-(?:expect-error|ignore)|\/\s*<reference )/;

interface Comment {
  value: string;
  loc: unknown;
}

interface Context {
  sourceCode: { getAllComments: () => Comment[] };
  report: (problem: { loc: unknown; messageId: string }) => void;
}

export default {
  meta: { name: "aether" },
  rules: {
    "no-comments": {
      meta: {
        type: "suggestion",
        messages: {
          comment:
            "No comments. Name the code so it explains itself, record a decision in docs/adr/, or file an issue for a workaround.",
        },
      },
      create(context: Context) {
        return {
          Program() {
            for (const comment of context.sourceCode.getAllComments()) {
              if (!DIRECTIVE.test(comment.value)) {
                context.report({ loc: comment.loc, messageId: "comment" });
              }
            }
          },
        };
      },
    },
  },
};
