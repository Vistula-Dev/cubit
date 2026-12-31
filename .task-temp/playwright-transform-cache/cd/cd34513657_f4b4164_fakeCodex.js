// fd6d370d14680eebb31acd789a85c93f941f9ced
"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.configureFakeCodex = configureFakeCodex;
var _nodeUrl = require("node:url");
var _promises = require("node:fs/promises");
var _nodePath = require("node:path");
/** Installs the fake Codex and its skills, and selects it in the settings. */
async function configureFakeCodex(userData) {
  for (const name of ['review', 'docs', 'ask-matt', 'blocked']) {
    const packagePath = (0, _nodePath.join)(userData, 'skills', name);
    await (0, _promises.mkdir)(packagePath, {
      recursive: true
    });
    await (0, _promises.writeFile)((0, _nodePath.join)(packagePath, 'SKILL.md'), `# ${name}\nPropose reviewed content.`);
    await (0, _promises.writeFile)((0, _nodePath.join)(packagePath, 'cubit-skill.json'), JSON.stringify({
      slots: name === 'ask-matt' ? [] : ['planning', 'specification', 'implementation', 'review'],
      ...(name === 'blocked' ? {
        tools: ['delegation']
      } : {})
    }));
  }
  const script = (0, _nodePath.join)(userData, 'app-server');
  const server = (0, _nodeUrl.pathToFileURL)((0, _nodePath.join)(process.cwd(), 'e2e', 'support', 'fakeCodexServer.ts'));
  await (0, _promises.writeFile)(script, `#!/usr/bin/env node\nimport(${JSON.stringify(server.href)})\n`);
  await (0, _promises.chmod)(script, 0o700);
  const executable = process.platform === 'win32' ? process.execPath : script;
  const config = {
    enabled: true,
    executable,
    home: '',
    model: 'fake-model',
    effort: ''
  };
  await (0, _promises.writeFile)((0, _nodePath.join)(userData, 'settings.json'), JSON.stringify({
    providers: {
      codex: config,
      opencode: {
        ...config,
        enabled: false,
        executable: '',
        model: ''
      }
    },
    // Tests that do not cover model recommendations start with the prompt already answered.
    'models.recommendationKey': 'codex:unknown'
  }));
}
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJfbm9kZVVybCIsInJlcXVpcmUiLCJfcHJvbWlzZXMiLCJfbm9kZVBhdGgiLCJjb25maWd1cmVGYWtlQ29kZXgiLCJ1c2VyRGF0YSIsIm5hbWUiLCJwYWNrYWdlUGF0aCIsImpvaW4iLCJta2RpciIsInJlY3Vyc2l2ZSIsIndyaXRlRmlsZSIsIkpTT04iLCJzdHJpbmdpZnkiLCJzbG90cyIsInRvb2xzIiwic2NyaXB0Iiwic2VydmVyIiwicGF0aFRvRmlsZVVSTCIsInByb2Nlc3MiLCJjd2QiLCJocmVmIiwiY2htb2QiLCJleGVjdXRhYmxlIiwicGxhdGZvcm0iLCJleGVjUGF0aCIsImNvbmZpZyIsImVuYWJsZWQiLCJob21lIiwibW9kZWwiLCJlZmZvcnQiLCJwcm92aWRlcnMiLCJjb2RleCIsIm9wZW5jb2RlIl0sInNvdXJjZXMiOlsiZmFrZUNvZGV4LnRzIl0sInNvdXJjZXNDb250ZW50IjpbImltcG9ydCB7IHBhdGhUb0ZpbGVVUkwgfSBmcm9tICdub2RlOnVybCdcclxuaW1wb3J0IHsgY2htb2QsIG1rZGlyLCB3cml0ZUZpbGUgfSBmcm9tICdub2RlOmZzL3Byb21pc2VzJ1xyXG5pbXBvcnQgeyBqb2luIH0gZnJvbSAnbm9kZTpwYXRoJ1xyXG5pbXBvcnQgdHlwZSB7IFByb3ZpZGVyQ29uZmlnIH0gZnJvbSAnLi4vLi4vc3JjL3NoYXJlZC9wcm92aWRlcnMnXHJcblxyXG4vKiogSW5zdGFsbHMgdGhlIGZha2UgQ29kZXggYW5kIGl0cyBza2lsbHMsIGFuZCBzZWxlY3RzIGl0IGluIHRoZSBzZXR0aW5ncy4gKi9cclxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGNvbmZpZ3VyZUZha2VDb2RleCh1c2VyRGF0YTogc3RyaW5nKTogUHJvbWlzZTx2b2lkPiB7XHJcbiAgZm9yIChjb25zdCBuYW1lIG9mIFsncmV2aWV3JywgJ2RvY3MnLCAnYXNrLW1hdHQnLCAnYmxvY2tlZCddKSB7XHJcbiAgICBjb25zdCBwYWNrYWdlUGF0aCA9IGpvaW4odXNlckRhdGEsICdza2lsbHMnLCBuYW1lKVxyXG4gICAgYXdhaXQgbWtkaXIocGFja2FnZVBhdGgsIHsgcmVjdXJzaXZlOiB0cnVlIH0pXHJcbiAgICBhd2FpdCB3cml0ZUZpbGUoam9pbihwYWNrYWdlUGF0aCwgJ1NLSUxMLm1kJyksIGAjICR7bmFtZX1cXG5Qcm9wb3NlIHJldmlld2VkIGNvbnRlbnQuYClcclxuICAgIGF3YWl0IHdyaXRlRmlsZShcclxuICAgICAgam9pbihwYWNrYWdlUGF0aCwgJ2N1Yml0LXNraWxsLmpzb24nKSxcclxuICAgICAgSlNPTi5zdHJpbmdpZnkoe1xyXG4gICAgICAgIHNsb3RzOiBuYW1lID09PSAnYXNrLW1hdHQnID8gW10gOiBbJ3BsYW5uaW5nJywgJ3NwZWNpZmljYXRpb24nLCAnaW1wbGVtZW50YXRpb24nLCAncmV2aWV3J10sXHJcbiAgICAgICAgLi4uKG5hbWUgPT09ICdibG9ja2VkJyA/IHsgdG9vbHM6IFsnZGVsZWdhdGlvbiddIH0gOiB7fSlcclxuICAgICAgfSlcclxuICAgIClcclxuICB9XHJcbiAgY29uc3Qgc2NyaXB0ID0gam9pbih1c2VyRGF0YSwgJ2FwcC1zZXJ2ZXInKVxyXG4gIGNvbnN0IHNlcnZlciA9IHBhdGhUb0ZpbGVVUkwoam9pbihwcm9jZXNzLmN3ZCgpLCAnZTJlJywgJ3N1cHBvcnQnLCAnZmFrZUNvZGV4U2VydmVyLnRzJykpXHJcbiAgYXdhaXQgd3JpdGVGaWxlKHNjcmlwdCwgYCMhL3Vzci9iaW4vZW52IG5vZGVcXG5pbXBvcnQoJHtKU09OLnN0cmluZ2lmeShzZXJ2ZXIuaHJlZil9KVxcbmApXHJcbiAgYXdhaXQgY2htb2Qoc2NyaXB0LCAwbzcwMClcclxuICBjb25zdCBleGVjdXRhYmxlID0gcHJvY2Vzcy5wbGF0Zm9ybSA9PT0gJ3dpbjMyJyA/IHByb2Nlc3MuZXhlY1BhdGggOiBzY3JpcHRcclxuICBjb25zdCBjb25maWc6IFByb3ZpZGVyQ29uZmlnID0ge1xyXG4gICAgZW5hYmxlZDogdHJ1ZSxcclxuICAgIGV4ZWN1dGFibGUsXHJcbiAgICBob21lOiAnJyxcclxuICAgIG1vZGVsOiAnZmFrZS1tb2RlbCcsXHJcbiAgICBlZmZvcnQ6ICcnXHJcbiAgfVxyXG4gIGF3YWl0IHdyaXRlRmlsZShcclxuICAgIGpvaW4odXNlckRhdGEsICdzZXR0aW5ncy5qc29uJyksXHJcbiAgICBKU09OLnN0cmluZ2lmeSh7XHJcbiAgICAgIHByb3ZpZGVyczoge1xyXG4gICAgICAgIGNvZGV4OiBjb25maWcsXHJcbiAgICAgICAgb3BlbmNvZGU6IHsgLi4uY29uZmlnLCBlbmFibGVkOiBmYWxzZSwgZXhlY3V0YWJsZTogJycsIG1vZGVsOiAnJyB9XHJcbiAgICAgIH0sXHJcbiAgICAgIC8vIFRlc3RzIHRoYXQgZG8gbm90IGNvdmVyIG1vZGVsIHJlY29tbWVuZGF0aW9ucyBzdGFydCB3aXRoIHRoZSBwcm9tcHQgYWxyZWFkeSBhbnN3ZXJlZC5cclxuICAgICAgJ21vZGVscy5yZWNvbW1lbmRhdGlvbktleSc6ICdjb2RleDp1bmtub3duJ1xyXG4gICAgfSlcclxuICApXHJcbn1cclxuIl0sIm1hcHBpbmdzIjoiOzs7Ozs7QUFBQSxJQUFBQSxRQUFBLEdBQUFDLE9BQUE7QUFDQSxJQUFBQyxTQUFBLEdBQUFELE9BQUE7QUFDQSxJQUFBRSxTQUFBLEdBQUFGLE9BQUE7QUFHQTtBQUNPLGVBQWVHLGtCQUFrQkEsQ0FBQ0MsUUFBZ0IsRUFBaUI7RUFDeEUsS0FBSyxNQUFNQyxJQUFJLElBQUksQ0FBQyxRQUFRLEVBQUUsTUFBTSxFQUFFLFVBQVUsRUFBRSxTQUFTLENBQUMsRUFBRTtJQUM1RCxNQUFNQyxXQUFXLEdBQUcsSUFBQUMsY0FBSSxFQUFDSCxRQUFRLEVBQUUsUUFBUSxFQUFFQyxJQUFJLENBQUM7SUFDbEQsTUFBTSxJQUFBRyxlQUFLLEVBQUNGLFdBQVcsRUFBRTtNQUFFRyxTQUFTLEVBQUU7SUFBSyxDQUFDLENBQUM7SUFDN0MsTUFBTSxJQUFBQyxtQkFBUyxFQUFDLElBQUFILGNBQUksRUFBQ0QsV0FBVyxFQUFFLFVBQVUsQ0FBQyxFQUFFLEtBQUtELElBQUksNkJBQTZCLENBQUM7SUFDdEYsTUFBTSxJQUFBSyxtQkFBUyxFQUNiLElBQUFILGNBQUksRUFBQ0QsV0FBVyxFQUFFLGtCQUFrQixDQUFDLEVBQ3JDSyxJQUFJLENBQUNDLFNBQVMsQ0FBQztNQUNiQyxLQUFLLEVBQUVSLElBQUksS0FBSyxVQUFVLEdBQUcsRUFBRSxHQUFHLENBQUMsVUFBVSxFQUFFLGVBQWUsRUFBRSxnQkFBZ0IsRUFBRSxRQUFRLENBQUM7TUFDM0YsSUFBSUEsSUFBSSxLQUFLLFNBQVMsR0FBRztRQUFFUyxLQUFLLEVBQUUsQ0FBQyxZQUFZO01BQUUsQ0FBQyxHQUFHLENBQUMsQ0FBQztJQUN6RCxDQUFDLENBQ0gsQ0FBQztFQUNIO0VBQ0EsTUFBTUMsTUFBTSxHQUFHLElBQUFSLGNBQUksRUFBQ0gsUUFBUSxFQUFFLFlBQVksQ0FBQztFQUMzQyxNQUFNWSxNQUFNLEdBQUcsSUFBQUMsc0JBQWEsRUFBQyxJQUFBVixjQUFJLEVBQUNXLE9BQU8sQ0FBQ0MsR0FBRyxDQUFDLENBQUMsRUFBRSxLQUFLLEVBQUUsU0FBUyxFQUFFLG9CQUFvQixDQUFDLENBQUM7RUFDekYsTUFBTSxJQUFBVCxtQkFBUyxFQUFDSyxNQUFNLEVBQUUsK0JBQStCSixJQUFJLENBQUNDLFNBQVMsQ0FBQ0ksTUFBTSxDQUFDSSxJQUFJLENBQUMsS0FBSyxDQUFDO0VBQ3hGLE1BQU0sSUFBQUMsZUFBSyxFQUFDTixNQUFNLEVBQUUsS0FBSyxDQUFDO0VBQzFCLE1BQU1PLFVBQVUsR0FBR0osT0FBTyxDQUFDSyxRQUFRLEtBQUssT0FBTyxHQUFHTCxPQUFPLENBQUNNLFFBQVEsR0FBR1QsTUFBTTtFQUMzRSxNQUFNVSxNQUFzQixHQUFHO0lBQzdCQyxPQUFPLEVBQUUsSUFBSTtJQUNiSixVQUFVO0lBQ1ZLLElBQUksRUFBRSxFQUFFO0lBQ1JDLEtBQUssRUFBRSxZQUFZO0lBQ25CQyxNQUFNLEVBQUU7RUFDVixDQUFDO0VBQ0QsTUFBTSxJQUFBbkIsbUJBQVMsRUFDYixJQUFBSCxjQUFJLEVBQUNILFFBQVEsRUFBRSxlQUFlLENBQUMsRUFDL0JPLElBQUksQ0FBQ0MsU0FBUyxDQUFDO0lBQ2JrQixTQUFTLEVBQUU7TUFDVEMsS0FBSyxFQUFFTixNQUFNO01BQ2JPLFFBQVEsRUFBRTtRQUFFLEdBQUdQLE1BQU07UUFBRUMsT0FBTyxFQUFFLEtBQUs7UUFBRUosVUFBVSxFQUFFLEVBQUU7UUFBRU0sS0FBSyxFQUFFO01BQUc7SUFDbkUsQ0FBQztJQUNEO0lBQ0EsMEJBQTBCLEVBQUU7RUFDOUIsQ0FBQyxDQUNILENBQUM7QUFDSCIsImlnbm9yZUxpc3QiOltdfQ==