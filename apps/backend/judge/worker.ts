import { getQuickJS } from "quickjs-emscripten";
import { suites } from "./cases";

self.onmessage = async ({ data: { questionId, code, language } }) => {
  const engine = await getQuickJS();
  const cases = suites[questionId]!.cases;
  if (language === "TypeScript") {
    // Strip type syntax in this worker. Only QuickJS executes the output.
    try {
      const ts = await import("typescript");
      const compiled = ts.transpileModule(code, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2020,
          module: ts.ModuleKind.ESNext,
        },
        reportDiagnostics: true,
      });
      if (compiled.diagnostics?.length) throw new Error("Syntax error");
      code = compiled.outputText;
    } catch {
      self.postMessage({
        questionId,
        passed: 0,
        total: cases.length,
        errors: cases.length,
        example: "Check TypeScript syntax and define solve without imports.",
      });
      return;
    }
  }
  let passed = 0,
    errors = 0;
  let example: string | undefined;
  for (const [args, expected] of cases) {
    const before = passed;
    const vm = engine.newContext();
    try {
      vm.runtime.setMemoryLimit(8 * 1024 * 1024);
      vm.runtime.setMaxStackSize(256 * 1024);
      const deadline = performance.now() + 80;
      vm.runtime.setInterruptHandler(() => performance.now() >= deadline);
      // No filesystem, network, module loader, host callbacks or shared test state.
      const result = vm.evalCode(
        code + "\n;solve(..." + JSON.stringify(args) + ")",
        "solution.js",
        { type: "global" },
      );
      if (result.error) {
        errors++;
        result.error.dispose();
      } else {
        if (
          vm.typeof(result.value) === "number" &&
          vm.getNumber(result.value) === expected
        )
          passed++;
        result.value.dispose();
      }
    } finally {
      vm.dispose();
    }
    if (before === passed && !example) {
      example =
        "solve(" +
        args.map((arg) => JSON.stringify(arg)).join(", ") +
        ") should return " +
        expected;
    }
  }
  self.postMessage({
    questionId,
    passed,
    total: cases.length,
    errors,
    example,
  });
};
