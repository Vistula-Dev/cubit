// Jest loads custom transformers through CommonJS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ts = require('typescript')

module.exports = {
  process(source, filename) {
    return {
      code: ts.transpileModule(source, {
        compilerOptions: {
          esModuleInterop: true,
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022
        },
        fileName: filename
      }).outputText
    }
  }
}
