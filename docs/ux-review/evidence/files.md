# File map

[Review guide](../README.md)

603 tracked files under src at d4e0eda. Sites link to interaction evidence. Names after paths are selected declarations for following callbacks into the main process. Assets and types are included for coverage.

## main

- [AgentRunSlot.ts](../../../src/main/AgentRunSlot.ts) · AgentRunSlot, claim, release, close
- [AppLifecycle.ts](../../../src/main/AppLifecycle.ts) · AppLifecycle, beforeMainWindowClose, beforeQuit, installUpdate, reset
- [AppServices.ts](../../../src/main/AppServices.ts)
- [BoundedTextBuffer.ts](../../../src/main/BoundedTextBuffer.ts) · BoundedTextBuffer, append, toString, clear
- [CredentialEncryption.ts](../../../src/main/CredentialEncryption.ts) · encryptsSecurely
- [ExpiringCache.ts](../../../src/main/ExpiringCache.ts) · ExpiringCache, get, delete, clear
- [TrustedIpc.ts](../../../src/main/TrustedIpc.ts) · ipcMetricName, TrustedIpc, handle, send, broadcast
- [UserFacingError.ts](../../../src/main/UserFacingError.ts) · UserFacingError, reportUnexpectedErrors, reportUnexpectedError, userMessage
- [answerRequest.ts](../../../src/main/answerRequest.ts) · answerRequest
- [errorCode.ts](../../../src/main/errorCode.ts) · errorCode
- [index.ts](../../../src/main/index.ts) · confirmStoppingRun, restrictPermissions, startDiagnostics, start, registerWorkspaceRequests
- [mapConcurrently.ts](../../../src/main/mapConcurrently.ts) · mapConcurrently
- [snapshotPublisher.ts](../../../src/main/snapshotPublisher.ts) · snapshotPublisher

## main/checks

- [CheckRunner.ts](../../../src/main/checks/CheckRunner.ts) · CheckRunner, run, windowsScript, escapeRegExp, compileSecretPattern, redactWithPattern, redactSecrets

## main/conversations

- [ActiveTurn.ts](../../../src/main/conversations/ActiveTurn.ts) · ActiveTurn, noteMessagePhase, writeAssistantText, recordPlan, resolvePlan, recordItem, changesWorkspaceOnly, appendActivity, addActivity, closeActivities, limited, newMessage
- [CitationRecovery.ts](../../../src/main/conversations/CitationRecovery.ts) · CitationRecovery, recover
- [ConversationDependencies.ts](../../../src/main/conversations/ConversationDependencies.ts)
- [ConversationDirectories.ts](../../../src/main/conversations/ConversationDirectories.ts) · ConversationDirectories, forConversation, forIdea, forScope, ideaFor
- [ConversationMethods.ts](../../../src/main/conversations/ConversationMethods.ts) · ConversationMethods, block, unblock, skillsReader, mentioned, prepare, turnOptions, validate, restartAvailable, canRestartMethod, presetSkill
- [ConversationService.ts](../../../src/main/conversations/ConversationService.ts) · ConversationService, load, request, codexExited, flush, hasActiveTurn, projectDeleted, workItemDeleted, newDiscussion, open, flushIdle, whileIdle, changeContext
- [ConversationSessions.ts](../../../src/main/conversations/ConversationSessions.ts) · ConversationSessions, all, get, require, forWorkItem, recent, create, add, addForWorkItem, close, closeWhere, delete, save, describe, reply, announce, announceWhere, newRecord, open, flushIdle, whileIdle, isChanging, beginChange, endChange, change
- [ConversationSubscriptions.ts](../../../src/main/conversations/ConversationSubscriptions.ts) · ConversationSubscriptions, emit, stream
- [ConversationTurns.ts](../../../src/main/conversations/ConversationTurns.ts) · ConversationTurns, send, turnPermission, pinnedMethod
- [IdeaAgents.ts](../../../src/main/conversations/IdeaAgents.ts) · IdeaAgents, prepare, captureExecutionMethods
- [ModelTargets.ts](../../../src/main/conversations/ModelTargets.ts) · ModelTargets, find, require
- [RuntimeConversation.ts](../../../src/main/conversations/RuntimeConversation.ts) · RuntimeConversation, whenFinished, setTurnDiff, summary, search, projection, send, rename, selectTarget, stop, respondToPermission, processStopped, flush, dispose, restoreSearchResults, turnFailure, turnError, approvalPolicy, permissionKey, isAgentOutput, promptWithHistory, staysInWorkspace
- [TurnDiffs.ts](../../../src/main/conversations/TurnDiffs.ts) · TurnDiffs, track, settled, flush
- [TurnRequest.ts](../../../src/main/conversations/TurnRequest.ts)
- [conversationRecords.ts](../../../src/main/conversations/conversationRecords.ts) · isPlanningConversation, recoverRecord, withoutProviderSession, replaceRecord, toRecord
- [describeActivityItem.ts](../../../src/main/conversations/describeActivityItem.ts) · describeActivityItem, stringifyDetail
- [difficultyEstimate.ts](../../../src/main/conversations/difficultyEstimate.ts) · runDifficultyEstimate, estimateDifficulty
- [mergeCitations.ts](../../../src/main/conversations/mergeCitations.ts) · mergeCitations
- [recoverSearchCitations.ts](../../../src/main/conversations/recoverSearchCitations.ts) · missingSearchCitations, recoverSearchCitations
- [registerConversations.ts](../../../src/main/conversations/registerConversations.ts) · registerConversations
- [runRestrictedPrompt.ts](../../../src/main/conversations/runRestrictedPrompt.ts) · runRestrictedPrompt, withContextFile
- [turnBranch.ts](../../../src/main/conversations/turnBranch.ts) · describeBranches, enterBranch, gitStep, isOwned, ownedBase, checkOutTemporarily

## main/conversations/prompts

- [difficultyEstimatePrompt.ts](../../../src/main/conversations/prompts/difficultyEstimatePrompt.ts) · buildDifficultyEstimateInspectionPrompt, buildDifficultyEstimatePrompt, buildDifficultyEstimateResultPrompt
- [ideaConversationPrompt.ts](../../../src/main/conversations/prompts/ideaConversationPrompt.ts) · ideaConversationInstructions
- [implementationConversationPrompt.ts](../../../src/main/conversations/prompts/implementationConversationPrompt.ts)
- [planningConversationPrompt.ts](../../../src/main/conversations/prompts/planningConversationPrompt.ts) · buildPlanningConversationPrompt
- [promptTasks.ts](../../../src/main/conversations/prompts/promptTasks.ts)
- [reviewConversationPrompt.ts](../../../src/main/conversations/prompts/reviewConversationPrompt.ts) · buildReviewPrompt

## main/conversations/skills

- [SkillCatalog.ts](../../../src/main/conversations/skills/SkillCatalog.ts) · SkillCatalog, toolsFor, load, refresh, forget, publicSkills
- [SkillMethodError.ts](../../../src/main/conversations/skills/SkillMethodError.ts) · SkillMethodError
- [SkillMethods.ts](../../../src/main/conversations/skills/SkillMethods.ts) · skillIdentity, digest, inside, boundedRead, capture, SkillMethods, inspect, pin, hasChanged, validate
- [SkillPresets.ts](../../../src/main/conversations/skills/SkillPresets.ts) · SkillPresets, request, defaultPreset, withSkill
- [relocateMethod.ts](../../../src/main/conversations/skills/relocateMethod.ts) · pathInCheckout, relocateMethod

## main/conversations/workflows

- [ImplementationWorkflow.ts](../../../src/main/conversations/workflows/ImplementationWorkflow.ts) · accepted, ImplementationWorkflow, acceptPlan, retry, status, changes, finish, applyReviewChanges, restart, proposalProblem, actionLedger, acceptedChanges
- [PlanningWorkflow.ts](../../../src/main/conversations/workflows/PlanningWorkflow.ts) · PlanningWorkflow, isStarting, assertNotStarting, cancel, cancelAll, codexExited, flush, promote, start, restart, recordTurn, recordPlan, applyPlanToWorkItem, recoverInterruptedWorkItem, recoverInterrupted, extractPlanTimelineEntry, appendIfMissing, reportsSame
- [ReviewWorkflow.ts](../../../src/main/conversations/workflows/ReviewWorkflow.ts) · ReviewWorkflow, cancel, flush, start, followUp, retry, requireUnresolvedReview, generateChanges, finalize, assertInReview, readStandards, reviewTurn
- [WorkflowContext.ts](../../../src/main/conversations/workflows/WorkflowContext.ts)
- [commitWorkspace.ts](../../../src/main/conversations/workflows/commitWorkspace.ts) · commitWorkspace
- [generateCommitMessage.ts](../../../src/main/conversations/workflows/generateCommitMessage.ts) · generateCommitMessage
- [generateReviewChanges.ts](../../../src/main/conversations/workflows/generateReviewChanges.ts) · generateReviewChanges
- [mergeLocalReview.ts](../../../src/main/conversations/workflows/mergeLocalReview.ts) · verifyLocalCheckout, mergeLocalReview

## main/diagnostics

- [DiagnosticService.ts](../../../src/main/diagnostics/DiagnosticService.ts) · DiagnosticService, initialize, collectUnexpectedShutdown, watch, setContext, rendererResponsive, capture, captureFatal, snapshot, report, exportWorkItem, acknowledge, remove, settle, closeClean, toIndexEntry, diagnosticError
- [SessionMarker.ts](../../../src/main/diagnostics/SessionMarker.ts) · SessionMarker, readPrevious, update, updateSync, flush, clear
- [collectEvidence.ts](../../../src/main/diagnostics/collectEvidence.ts) · gitChanges, collectEvidence
- [redact.ts](../../../src/main/diagnostics/redact.ts) · redactText, redactDiagnostic
- [registerDiagnostics.ts](../../../src/main/diagnostics/registerDiagnostics.ts) · registerDiagnostics
- [replaceFile.ts](../../../src/main/diagnostics/replaceFile.ts) · replaceFile

## main/ideas

- [ActiveGeneration.ts](../../../src/main/ideas/ActiveGeneration.ts) · ActiveGeneration, assertActive, cancel, codexExited
- [IdeaDeliveryService.ts](../../../src/main/ideas/IdeaDeliveryService.ts) · isDeliveryRequest, activeIdea, reviewedSpecification, validateProposal, acceptedInput, descriptionHtml, workItemFromInput, replaceableBreakdown, nextBreakdown, adoptableItem, hasStarted, renewedInput, IdeaDeliveryService, request, replaceIdea
- [IdeaGeneration.ts](../../../src/main/ideas/IdeaGeneration.ts) · IdeaGeneration, run, draftSpecification, draftBreakdown, extractDiscussion, suggestProject, cancel, cancelAll, codexExited
- [IdeaService.ts](../../../src/main/ideas/IdeaService.ts) · IdeaService, request, discussionTitles, researchTitle
- [extractDiscussion.ts](../../../src/main/ideas/extractDiscussion.ts) · extractDiscussion
- [generateBreakdown.ts](../../../src/main/ideas/generateBreakdown.ts) · generateBreakdown
- [generateIdeaContent.ts](../../../src/main/ideas/generateIdeaContent.ts) · discussionMessages, ideaContext, ideaPrompt, ideaPromptStart, InvalidIdeaResponse, runIdeaPrompt, runIdeaPromptOnce, validateDiscussionSources, generateIdeaContent
- [generateProjectDefaults.ts](../../../src/main/ideas/generateProjectDefaults.ts) · reviewedSpecificationPrompt, generateProjectDefaults
- [generateSpecification.ts](../../../src/main/ideas/generateSpecification.ts) · emptyStagedState, stagedState, draftFromEvidence, generateSpecification
- [ideaChanges.ts](../../../src/main/ideas/ideaChanges.ts) · applyIdeaEdit, addDiscussion, changeIdea, edit, questionToAnswer, attachProject, saveRevision, reviewRevision, validateEvidence
- [ideaDiscussion.ts](../../../src/main/ideas/ideaDiscussion.ts) · discussionRecords, discussionIsUnchanged
- [registerIdeas.ts](../../../src/main/ideas/registerIdeas.ts) · registerIdeas
- [specificationEvidence.ts](../../../src/main/ideas/specificationEvidence.ts) · evidenceLabelIndex, specificationBudget, requireBudget, isContextOverflow, runDirectPrompt, fragments, jsonBytes, fitPromptItems, fitPromptText, jsonCharacterBytes, ledgerView, requireSources, qualifyEntries, extractSpecificationEvidence
- [specificationIsStale.ts](../../../src/main/ideas/specificationIsStale.ts) · specificationIsStale

## main/integrations/clickup

- [ClickUpClient.ts](../../../src/main/integrations/clickup/ClickUpClient.ts) · ClickUpClient, api, account, list, task, taskOptions, create, markerMatches, assigned, update, dependencies, addDependency, postPR, postOnce
- [ClickUpCredentials.ts](../../../src/main/integrations/clickup/ClickUpCredentials.ts) · ClickUpCredentials, read, token, save
- [ClickUpDelivery.ts](../../../src/main/integrations/clickup/ClickUpDelivery.ts) · ClickUpDelivery, publishDependencies, previewDelivery, publishDelivery, resolveScope
- [ClickUpService.ts](../../../src/main/integrations/clickup/ClickUpService.ts) · ClickUpService, request, prepareTaskForExecution, close
- [clickUpTask.ts](../../../src/main/integrations/clickup/clickUpTask.ts) · remoteTask, remoteList, clickUpUpdate

## main/integrations/github

- [GitHubBranchPublication.ts](../../../src/main/integrations/github/GitHubBranchPublication.ts) · GitHubBranchPublication, reply, publish, workspaceCreated
- [GitHubClient.ts](../../../src/main/integrations/github/GitHubClient.ts) · executeGitHub, repositoryPath, repositoryMergeOptions, assertWritable, assertPullRequest, GitHubClient, status, account, recentAccount, repository, forget, branches, paginate, api, query
- [GitHubConnection.ts](../../../src/main/integrations/github/GitHubConnection.ts) · GitHubConnection, project, repository, bind, unbind, binding, verifiedBinding, writableBinding, mergeOptions
- [GitHubError.ts](../../../src/main/integrations/github/GitHubError.ts) · GitHubError
- [GitHubIssuesClient.ts](../../../src/main/integrations/github/GitHubIssuesClient.ts) · GitHubIssuesClient, account, recentAccount, list, task, taskOptions, create, markerMatches, update, browse
- [GitHubIssuesCredentials.ts](../../../src/main/integrations/github/GitHubIssuesCredentials.ts) · GitHubIssuesCredentials, read, token
- [GitHubIssuesService.ts](../../../src/main/integrations/github/GitHubIssuesService.ts) · GitHubIssuesService, request, prepareTaskForExecution, close
- [GitHubMerging.ts](../../../src/main/integrations/github/GitHubMerging.ts) · GitHubMerging, merge, setAutoMerge, enableAutoMerge
- [GitHubPrerequisites.ts](../../../src/main/integrations/github/GitHubPrerequisites.ts) · GitHubPrerequisites, evidence
- [GitHubPullRequests.ts](../../../src/main/integrations/github/GitHubPullRequests.ts) · GitHubPullRequests, list, link, sync, syncProject, preview, publish, create
- [GitHubService.ts](../../../src/main/integrations/github/GitHubService.ts) · GitHubService, request
- [GitHubStore.ts](../../../src/main/integrations/github/GitHubStore.ts) · GitHubStore, read, update
- [GitHubWorkspace.ts](../../../src/main/integrations/github/GitHubWorkspace.ts) · GitHubWorkspace, pushTarget, remoteHead, createBranch, git, inspectBranch, inspect, push
- [PullRequestLinks.ts](../../../src/main/integrations/github/PullRequestLinks.ts) · projectWorkItem, describePullRequest, PullRequestLinks, workItem, context, unmerged, read, find, save, record
- [generatePullRequestSummaries.ts](../../../src/main/integrations/github/generatePullRequestSummaries.ts) · generatePullRequestSummaries
- [parseGitNumstat.ts](../../../src/main/integrations/github/parseGitNumstat.ts) · parseGitNumstat
- [publishableWork.ts](../../../src/main/integrations/github/publishableWork.ts) · reviewEvidence, transcript, summaryInput
- [pullRequestDescription.ts](../../../src/main/integrations/github/pullRequestDescription.ts) · nestSummaryHeadings, verificationFailures, buildPullRequestDescription
- [pullRequestTimeline.ts](../../../src/main/integrations/github/pullRequestTimeline.ts) · pullRequestTimelineEntries

## main/integrations

- [registerIntegrations.ts](../../../src/main/integrations/registerIntegrations.ts) · linkedPullRequest, registerIntegrations

## main/integrations/taskSources

- [TaskSourceAdapter.ts](../../../src/main/integrations/taskSources/TaskSourceAdapter.ts)
- [TaskSourceDescriptor.ts](../../../src/main/integrations/taskSources/TaskSourceDescriptor.ts)
- [TaskSourceError.ts](../../../src/main/integrations/taskSources/TaskSourceError.ts) · TaskSourceError
- [TaskSourcePublication.ts](../../../src/main/integrations/taskSources/TaskSourcePublication.ts) · revision, linkValues, TaskSourcePublication, destination, preview, publish, reconcile, previewLink, link, unlink
- [TaskSourceService.ts](../../../src/main/integrations/taskSources/TaskSourceService.ts) · hasTaskProgress, acceptsUpdates, TaskSourceService, exclusive, state, snapshot, apply, answer, publish, edit, prepareTaskForExecution, refresh, close
- [externalTask.ts](../../../src/main/integrations/taskSources/externalTask.ts) · isLinkedTo, bindingCovers, assignment, remoteFields, externalTask
- [publicationDescription.ts](../../../src/main/integrations/taskSources/publicationDescription.ts) · publicationDescription, publicationContent
- [reconcileTask.ts](../../../src/main/integrations/taskSources/reconcileTask.ts) · unavailable, routed, reconcileTask
- [taskChanges.ts](../../../src/main/integrations/taskSources/taskChanges.ts) · setOf, taskChanges

## main/performance

- [PerformanceTracker.ts](../../../src/main/performance/PerformanceTracker.ts) · roundMs, roundMB, recordBucket, summarizeBuckets, isPromiseLike, pushSlowEvent, PerformanceTracker, markStartup, increment, recordMain, measure, ingestRenderer, reset, snapshot
- [registerPerformance.ts](../../../src/main/performance/registerPerformance.ts) · registerPerformance

## main/persistence

- [AtomicJsonFile.ts](../../../src/main/persistence/AtomicJsonFile.ts) · AtomicJsonFile, read, write, readFailure, isRecord, isSchemaVersion, isCurrentSchemaVersion
- [PersistenceService.ts](../../../src/main/persistence/PersistenceService.ts) · PersistenceService, onSaved, workspaceDirectory, advisoryDirectory, saveAttachments, readAttachment, deleteAttachments, cachedState, load, loadItem, loadProject, update, flush, isSameState, isSameArray, validateAndIsolateState, validateAndIsolateSlice
- [PersistenceWorkerClient.ts](../../../src/main/persistence/PersistenceWorkerClient.ts) · workerFailure, PersistenceWorkerClient, read, write
- [SavedState.ts](../../../src/main/persistence/SavedState.ts) · SavedState, state, item, project, update, updateItem, persistenceFailure
- [SkillCaptures.ts](../../../src/main/persistence/SkillCaptures.ts) · digestOf, SkillCaptures, save, read
- [appStateFile.ts](../../../src/main/persistence/appStateFile.ts) · createAppStateFile
- [broadcastSavedState.ts](../../../src/main/persistence/broadcastSavedState.ts) · projectRun, projectWorkItems, broadcastSavedState
- [persistenceWorker.ts](../../../src/main/persistence/persistenceWorker.ts) · workerFailure, sanitizeResult
- [resetPersistentState.ts](../../../src/main/persistence/resetPersistentState.ts) · resetPersistentState
- [schemas.ts](../../../src/main/persistence/schemas.ts)
- [writeFileAtomically.ts](../../../src/main/persistence/writeFileAtomically.ts) · writeFileAtomically, replaceFile

## main/projects

- [ProjectService.ts](../../../src/main/projects/ProjectService.ts) · notConnected, ProjectService, connect, request, executionDirectory, supportingDirectory, withoutProject
- [projectRepository.ts](../../../src/main/projects/projectRepository.ts) · initializeRepository, resolveRepository, notARepository, gitDiagnostic
- [projectStandards.ts](../../../src/main/projects/projectStandards.ts) · discoverProjectStandards, resolveStandardFile

## main/providers

- [AgentRuntimeProcess.ts](../../../src/main/providers/AgentRuntimeProcess.ts)
- [OwnedProcess.ts](../../../src/main/providers/OwnedProcess.ts) · OwnedProcess, send, reply, endInput, onMessage, request, stop
- [PendingRequests.ts](../../../src/main/providers/PendingRequests.ts) · PendingRequests, request, resolve, reject, rejectAll
- [Provider.ts](../../../src/main/providers/Provider.ts)
- [ProviderChild.ts](../../../src/main/providers/ProviderChild.ts) · ProviderChild, write, writeIfRunning, endInput, stop
- [ProviderManager.ts](../../../src/main/providers/ProviderManager.ts) · changedProviders, ProviderManager, connect, statuses, conversationTargets, defaultConversationTarget, connectConversation, connectReadOnly, login, discover, check, refreshAllowances, findUpdate, update, stop, shutdown, stopAll
- [ProviderRuntime.ts](../../../src/main/providers/ProviderRuntime.ts) · newProviderRuntime, clearAllowance, requireExecutable
- [ProviderStore.ts](../../../src/main/providers/ProviderStore.ts) · ProviderStore, load, config, credential, configure, setCredential, redact
- [ProviderUpdates.ts](../../../src/main/providers/ProviderUpdates.ts) · isNewerRelease, installMethod, updateCommand, fetchText, npmLatest, claudeLatest, antigravityLatest, findProviderUpdate, installProviderUpdate
- [RuntimeAdapter.ts](../../../src/main/providers/RuntimeAdapter.ts) · RuntimeAdapter, openThread, startTurn, interruptTurn, closeThread, listSkills, approve, decline, stop, onMessage, supportsDelegation, declineElicitation, assertUsable, emit
- [RuntimeConnection.ts](../../../src/main/providers/RuntimeConnection.ts)
- [allowance.ts](../../../src/main/providers/allowance.ts) · mergeWindows, mergeAllowance
- [discovery.ts](../../../src/main/providers/discovery.ts) · expandPath, codexNpmBinaries, openCodeShimBinaries, packagedBinaries, discoverExecutable, providerEnvironment, claudeCodeEnvironment, antigravityEnvironment, openCodeEnvironment
- [idleThreads.ts](../../../src/main/providers/idleThreads.ts) · idleThreads
- [processTree.ts](../../../src/main/providers/processTree.ts) · spawnProviderProcess, terminateProcessTree
- [providerAllowances.ts](../../../src/main/providers/providerAllowances.ts) · wasAllowanceReadRecently, readAllowance, trackAllowance
- [readOnlyRun.ts](../../../src/main/providers/readOnlyRun.ts) · isReadOnlyRepositoryCommand, listsFilesOnly, isRepositoryInspectionCommand, readsRepositoryOnly, showsRepositoryContent, assertRepositoryInspected, startReadOnlyThread, runReadOnly, turnFailure
- [registerProviders.ts](../../../src/main/providers/registerProviders.ts) · registerProviders, runProviderCommand, requireCodex, selectPath, readCredentialFile, connectProviders
- [runtimeMessages.ts](../../../src/main/providers/runtimeMessages.ts)
- [skillFiles.ts](../../../src/main/providers/skillFiles.ts) · frontmatter, readSkillsDirectory

## main/providers/acp

- [AcpClient.ts](../../../src/main/providers/acp/AcpClient.ts) · AcpClient, notify, respondResult, respondError, request, stop
- [AcpRequestError.ts](../../../src/main/providers/acp/AcpRequestError.ts) · AcpRequestError
- [acpPermissionOutcome.ts](../../../src/main/providers/acp/acpPermissionOutcome.ts) · acpPermissionOutcome
- [acpPrompt.ts](../../../src/main/providers/acp/acpPrompt.ts) · extractJsonText, buildAcpPrompt

## main/providers/antigravity

- [AntigravityProcess.ts](../../../src/main/providers/antigravity/AntigravityProcess.ts) · authMethodForEnv, chunkText, isSignInRequiredError, AntigravityProcess, probe, ensureConnected, interruptTurn, closeThread, listSkills, approve, decline, stop, openThread, startTurn
- [AntigravityProvider.ts](../../../src/main/providers/antigravity/AntigravityProvider.ts) · AntigravityProvider, environment, connect, inspect, readAllowance
- [antigravityItems.ts](../../../src/main/providers/antigravity/antigravityItems.ts) · asRecord, firstString, firstInt, clip, mapAcpToolStatus, extractPaths, mergeAcpToolCall, extractCommandLine, extractCommandActions, permissionToolCall, extractToolCwd, extractOutputText, extractFileChanges, acpToolItem, isReadOnlyAcpKind, permissionPathsOutsideWorkspace
- [antigravityProtocol.ts](../../../src/main/providers/antigravity/antigravityProtocol.ts) · parseAntigravityVersion, isAntigravitySupportedVersion, antigravityAppendsSystemPrompt, antigravitySessionMeta, flattenConfigSelectOptions, antigravityThinkingConfig, extractAntigravityModels
- [antigravitySkills.ts](../../../src/main/providers/antigravity/antigravitySkills.ts) · configuredSkillDirs, listAntigravitySkills
- [antigravityUsage.ts](../../../src/main/providers/antigravity/antigravityUsage.ts) · clampPercent, parseResetSeconds, parseAntigravityUsageOutput, readAntigravityUsage

## main/providers/claudeCode

- [ClaudeCodeProcess.ts](../../../src/main/providers/claudeCode/ClaudeCodeProcess.ts) · ClaudeCodeProcess, interruptTurn, closeThread, listSkills, approve, decline, stop, openThread, startTurn, turnContent
- [ClaudeCodeProvider.ts](../../../src/main/providers/claudeCode/ClaudeCodeProvider.ts) · ClaudeCodeProvider, environment, connect, inspect, readAllowance
- [ClaudeCodeTurn.ts](../../../src/main/providers/claudeCode/ClaudeCodeTurn.ts) · ClaudeCodeTurn, interrupt, stop, respond
- [claudeCodeItems.ts](../../../src/main/providers/claudeCode/claudeCodeItems.ts) · text, clip, toolKind, isHiddenTool, toolFilePath, commandActions, commandTitle, fileChangeDiff, toolResultText, toolItem
- [claudeCodeProtocol.ts](../../../src/main/providers/claudeCode/claudeCodeProtocol.ts)
- [claudeCodeSkills.ts](../../../src/main/providers/claudeCode/claudeCodeSkills.ts) · listClaudeSkills
- [claudeCodeStatus.ts](../../../src/main/providers/claudeCode/claudeCodeStatus.ts) · readClaudeCodeStatus
- [claudeCodeUsage.ts](../../../src/main/providers/claudeCode/claudeCodeUsage.ts) · allowanceWindow, claudeCodeUsageReply, claudeCodeRateLimitUpdate, readClaudeCodeUsage

## main/providers/codex

- [CodexProcess.ts](../../../src/main/providers/codex/CodexProcess.ts) · CodexProcess, onMessage, stop, initialize, useApiKey, startLogin, readAccount, listModels, readAllowance, openThread, startTurn, interruptTurn, closeThread, listSkills, supportsDelegation, readThreadItems, approve, decline, declineElicitation
- [CodexProvider.ts](../../../src/main/providers/codex/CodexProvider.ts) · CodexProvider, environment, connect, inspect, readAllowance
- [codexModels.ts](../../../src/main/providers/codex/codexModels.ts) · listCodexModels
- [packageCaches.ts](../../../src/main/providers/codex/packageCaches.ts) · cachePath, packageCacheEnvironment, preparePackageCaches

## main/providers/openCode

- [OpenCodeProcess.ts](../../../src/main/providers/openCode/OpenCodeProcess.ts) · OpenCodeProcess, connect, openThread, startTurn, interruptTurn, closeThread, listSkills, approve, decline, stop
- [OpenCodeProvider.ts](../../../src/main/providers/openCode/OpenCodeProvider.ts) · OpenCodeProvider, environment, connect, inspect, readAllowance
- [OpenCodeTurn.ts](../../../src/main/providers/openCode/OpenCodeTurn.ts) · OpenCodeTurn, interrupt, stop, respond, update, requestPermission
- [openCodeItems.ts](../../../src/main/providers/openCode/openCodeItems.ts) · text, clip, toolKind, toolFilePaths, toolFilePath, outputText, mergeTool, commandTitle, commandActions, fileChangeDiff, toolItem
- [openCodeModels.ts](../../../src/main/providers/openCode/openCodeModels.ts) · openCodeModelIds, listOpenCodeModels
- [openCodeProtocol.ts](../../../src/main/providers/openCode/openCodeProtocol.ts)

## main/repository

- [WorkspaceGitError.ts](../../../src/main/repository/WorkspaceGitError.ts) · WorkspaceGitError
- [WorkspaceToolsService.ts](../../../src/main/repository/WorkspaceToolsService.ts) · WorkspaceToolsService, request
- [git.ts](../../../src/main/repository/git.ts) · setGitObserver, gitSubcommand, git, remoteOptions, currentBranch, headCommit, localBranches, branchesContaining, descendsFrom, parseGitHubRemote, gitHubRemotes
- [isInsideWorkspace.ts](../../../src/main/repository/isInsideWorkspace.ts) · realLocation, isInsideWorkspace
- [removeAgentCredits.ts](../../../src/main/repository/removeAgentCredits.ts) · isAgentAuthor, removeAgentCredits
- [updateFromUpstream.ts](../../../src/main/repository/updateFromUpstream.ts) · findUpstream, changesSubmodules, updateFromUpstream
- [workspaceChanges.ts](../../../src/main/repository/workspaceChanges.ts) · snapshotTree, changesSince, repositoryStatus, repositoryChanges, hasUncommittedChanges, newFileDiffs, newFileDiff

## main/settings

- [SettingsStore.ts](../../../src/main/settings/SettingsStore.ts) · parseSettings, parseSettingsText, formatSettings, SettingsStore, connect, snapshot, subscribe, load, watch, close, refresh, patch, write
- [registerSettings.ts](../../../src/main/settings/registerSettings.ts) · registerSettings

## main/terminal

- [TerminalService.ts](../../../src/main/terminal/TerminalService.ts) · TerminalService, request, closeAll
- [powerShellIntegration.ts](../../../src/main/terminal/powerShellIntegration.ts)
- [shells.ts](../../../src/main/terminal/shells.ts) · shellCacheKey, clearShellCache, discoverShells, probeShells

## main/updates

- [AppUpdater.ts](../../../src/main/updates/AppUpdater.ts) · AppUpdater, start, check, install

## main/windows

- [AppWindows.ts](../../../src/main/windows/AppWindows.ts) · AppWindows, reopenOnActivate, matchTitleBar
- [WorkbenchWindows.ts](../../../src/main/windows/WorkbenchWindows.ts) · reply, WorkbenchWindows, initialize, preserveForQuit
- [registerSpellchecking.ts](../../../src/main/windows/registerSpellchecking.ts) · configureSpellcheckingSession, executeContextMenu, dismissContextMenu, registerSpellchecking
- [registerWorkspaceBrowser.ts](../../../src/main/windows/registerWorkspaceBrowser.ts) · configureBrowserSession, registerWorkspaceBrowser

## main/workItems

- [WorkItemRuns.ts](../../../src/main/workItems/WorkItemRuns.ts) · WorkItemRuns, claim, claimFor, release, startDeadline, continue, abandon, update, recoverInterrupted, recoverInterruptedWorkItem, newRun, appendToTimeline, changeRun, runCollection, runFailure
- [WorkItemWorkspaces.ts](../../../src/main/workItems/WorkItemWorkspaces.ts) · branchSlug, sharedGitDirectory, WorkItemWorkspaces, prepareForExecution, directory, prepare
- [codeDependencyReadiness.ts](../../../src/main/workItems/codeDependencyReadiness.ts) · assertCodeDependencyBase
- [workItemCommands.ts](../../../src/main/workItems/workItemCommands.ts) · lifecycleOf, newWorkItem, nextOrdering, applyWorkItemCommand, replaceItem, lifecyclePeers, createWorkItem, editWorkItem, deleteWorkItem, moveWorkItem

## preload

- [index.d.ts](../../../src/preload/index.d.ts)
- [index.ts](../../../src/preload/index.ts) · listen

## renderer

- [index.html](../../../src/renderer/index.html)

## renderer/src

- [App.tsx](../../../src/renderer/src/App.tsx) · [6 sites](shell.md#apptsx) · TabLayout, WorkbenchNotices, App
- [env.d.ts](../../../src/renderer/src/env.d.ts)
- [main.tsx](../../../src/renderer/src/main.tsx) · [1 sites](shell.md#maintsx)

## renderer/src/app

- [PanelResizeHandles.tsx](../../../src/renderer/src/app/PanelResizeHandles.tsx) · [6 sites](shell.md#panelresizehandlestsx) · ResizeHandle, PanelResizeHandle, TerminalResizeHandle, PanelResizeHandles
- [SupportingPanelTabs.tsx](../../../src/renderer/src/app/SupportingPanelTabs.tsx) · [3 sites](shell.md#supportingpaneltabstsx) · AddPanelMenu, SupportingPanelTabs
- [TitleBar.tsx](../../../src/renderer/src/app/TitleBar.tsx) · [5 sites](shell.md#titlebartsx) · PanelToggle, TitleBarControls, TitleBar
- [TopMenus.tsx](../../../src/renderer/src/app/TopMenus.tsx) · [7 sites](shell.md#topmenustsx) · CommandItem, MenuBranch, MenuContents, CompactMenus, DesktopMenuTrigger, DesktopMenuDropdown, DesktopMenu, DesktopMenus, TopMenus
- [WorkbenchLayout.tsx](../../../src/renderer/src/app/WorkbenchLayout.tsx) · [4 sites](shell.md#workbenchlayouttsx) · TerminalBootstrap, SupportingPanel, TerminalRow, gridTemplate, WorkbenchLayout
- [WorkbenchNavigation.tsx](../../../src/renderer/src/app/WorkbenchNavigation.tsx) · [3 sites](shell.md#workbenchnavigationtsx) · WorkbenchNavigation
- [WorkbenchTabContent.tsx](../../../src/renderer/src/app/WorkbenchTabContent.tsx) · [7 sites](shell.md#workbenchtabcontenttsx) · openFrom, workItemConversationIds, InboxTab, IdeaTab, ConversationTab, ProjectTab, ProjectEditorTab, WorkItemTab, TabContentView, WorkbenchTabContent
- [useEntityCommands.ts](../../../src/renderer/src/app/useEntityCommands.ts) · useEntityCommands
- [useSupportingTabs.tsx](../../../src/renderer/src/app/useSupportingTabs.tsx) · [1 sites](shell.md#usesupportingtabstsx) · useSupportingTabs
- [useWorkbench.ts](../../../src/renderer/src/app/useWorkbench.ts) · tabExists, useWorkbench, tabContext, activeContext, openProjectIds, tabTitle, useIdeaSections
- [useWorkbenchPanels.ts](../../../src/renderer/src/app/useWorkbenchPanels.ts) · [1 sites](shell.md#useworkbenchpanelsts) · useSavedPanel, useSideBarShortcuts, useWorkbenchPanels
- [workbenchSupportingSections.tsx](../../../src/renderer/src/app/workbenchSupportingSections.tsx) · [1 sites](shell.md#workbenchsupportingsectionstsx) · conversationSections, workbenchSupportingSections

## renderer/src/assets

- [base.css](../../../src/renderer/src/assets/base.css)
- [main.css](../../../src/renderer/src/assets/main.css) · [11 sites](shell.md#maincss)
- [opencode-logo.svg](../../../src/renderer/src/assets/opencode-logo.svg)
- [wavy-lines.svg](../../../src/renderer/src/assets/wavy-lines.svg)

## renderer/src/assets/fonts

- [03f409efd3d7d46a.woff2](../../../src/renderer/src/assets/fonts/03f409efd3d7d46a.woff2)
- [03f68214b883ae8c.woff2](../../../src/renderer/src/assets/fonts/03f68214b883ae8c.woff2)
- [04f5d4cf5133f1ae.woff2](../../../src/renderer/src/assets/fonts/04f5d4cf5133f1ae.woff2)
- [16e389c2445ba3a5.woff2](../../../src/renderer/src/assets/fonts/16e389c2445ba3a5.woff2)
- [1d5c1c60b44a0eb7.woff2](../../../src/renderer/src/assets/fonts/1d5c1c60b44a0eb7.woff2)
- [2120d32cc63854bd.woff2](../../../src/renderer/src/assets/fonts/2120d32cc63854bd.woff2)
- [394d6d1d24578c9a.woff2](../../../src/renderer/src/assets/fonts/394d6d1d24578c9a.woff2)
- [49aeef78add9296c.woff2](../../../src/renderer/src/assets/fonts/49aeef78add9296c.woff2)
- [4e9ff6ab2f8318c8.woff2](../../../src/renderer/src/assets/fonts/4e9ff6ab2f8318c8.woff2)
- [56b5385d2469a414.woff2](../../../src/renderer/src/assets/fonts/56b5385d2469a414.woff2)
- [651c5f95fc9c7f61.woff2](../../../src/renderer/src/assets/fonts/651c5f95fc9c7f61.woff2)
- [67a66346b01b5b6c.woff2](../../../src/renderer/src/assets/fonts/67a66346b01b5b6c.woff2)
- [7185bd48e9f999d7.woff2](../../../src/renderer/src/assets/fonts/7185bd48e9f999d7.woff2)
- [736cb03808057ffa.woff2](../../../src/renderer/src/assets/fonts/736cb03808057ffa.woff2)
- [74080d1969399319.woff2](../../../src/renderer/src/assets/fonts/74080d1969399319.woff2)
- [799a4673a6dd6ff3.woff2](../../../src/renderer/src/assets/fonts/799a4673a6dd6ff3.woff2)
- [7b8cec7ab6994120.woff2](../../../src/renderer/src/assets/fonts/7b8cec7ab6994120.woff2)
- [7cd73d03816737d7.woff2](../../../src/renderer/src/assets/fonts/7cd73d03816737d7.woff2)
- [811d445e001306ba.woff2](../../../src/renderer/src/assets/fonts/811d445e001306ba.woff2)
- [869eb98e8da1f4a0.woff2](../../../src/renderer/src/assets/fonts/869eb98e8da1f4a0.woff2)
- [87d84ad263135dff.woff2](../../../src/renderer/src/assets/fonts/87d84ad263135dff.woff2)
- [886f7d279fb915d0.woff2](../../../src/renderer/src/assets/fonts/886f7d279fb915d0.woff2)
- [8fb97d01f62fe736.woff2](../../../src/renderer/src/assets/fonts/8fb97d01f62fe736.woff2)
- [98b7ce60e4ad3b20.woff2](../../../src/renderer/src/assets/fonts/98b7ce60e4ad3b20.woff2)
- [9cc641b38def29d8.woff2](../../../src/renderer/src/assets/fonts/9cc641b38def29d8.woff2)
- [9cf9d609b7e14b2f.woff2](../../../src/renderer/src/assets/fonts/9cf9d609b7e14b2f.woff2)
- [9dd8813def164cf1.woff2](../../../src/renderer/src/assets/fonts/9dd8813def164cf1.woff2)
- [9e4389699d6488a8.woff2](../../../src/renderer/src/assets/fonts/9e4389699d6488a8.woff2)
- [a5c409e230320487.woff2](../../../src/renderer/src/assets/fonts/a5c409e230320487.woff2)
- [atkinsonhyperlegible-OFL.txt](../../../src/renderer/src/assets/fonts/atkinsonhyperlegible-OFL.txt)
- [c3d395dae0130f65.woff2](../../../src/renderer/src/assets/fonts/c3d395dae0130f65.woff2)
- [c665f2facdd22bec.woff2](../../../src/renderer/src/assets/fonts/c665f2facdd22bec.woff2)
- [d2821cfac2da58ec.woff2](../../../src/renderer/src/assets/fonts/d2821cfac2da58ec.woff2)
- [d7c95d9600d85c59.woff2](../../../src/renderer/src/assets/fonts/d7c95d9600d85c59.woff2)
- [dd9e78c55ee7f880.woff2](../../../src/renderer/src/assets/fonts/dd9e78c55ee7f880.woff2)
- [df7939d2e874c251.woff2](../../../src/renderer/src/assets/fonts/df7939d2e874c251.woff2)
- [e3301fa08c635a39.woff2](../../../src/renderer/src/assets/fonts/e3301fa08c635a39.woff2)
- [fonts.css](../../../src/renderer/src/assets/fonts/fonts.css)
- [inter-OFL.txt](../../../src/renderer/src/assets/fonts/inter-OFL.txt)
- [jetbrainsmono-OFL.txt](../../../src/renderer/src/assets/fonts/jetbrainsmono-OFL.txt)
- [joan-OFL.txt](../../../src/renderer/src/assets/fonts/joan-OFL.txt)

## renderer/src/components

- [AssistantMarkdown.tsx](../../../src/renderer/src/components/AssistantMarkdown.tsx) · [4 sites](common.md#assistantmarkdowntsx) · useStreamingFadePlugin, CodeBlock
- [CollapsibleCard.tsx](../../../src/renderer/src/components/CollapsibleCard.tsx) · [2 sites](common.md#collapsiblecardtsx) · CollapsibleCard
- [ConfirmationModal.tsx](../../../src/renderer/src/components/ConfirmationModal.tsx) · [3 sites](common.md#confirmationmodaltsx) · ConfirmationContent, ConfirmationModal
- [DeleteConfirmationControl.tsx](../../../src/renderer/src/components/DeleteConfirmationControl.tsx) · [4 sites](common.md#deleteconfirmationcontroltsx) · DeleteConfirmationControl
- [DiffCounts.tsx](../../../src/renderer/src/components/DiffCounts.tsx) · DiffCounts
- [FieldHeader.tsx](../../../src/renderer/src/components/FieldHeader.tsx) · [2 sites](common.md#fieldheadertsx) · FieldAction, FieldHeader
- [FileViewerRow.tsx](../../../src/renderer/src/components/FileViewerRow.tsx) · [1 sites](common.md#fileviewerrowtsx) · FileTypeIcon, FileViewerRow
- [GitDiff.tsx](../../../src/renderer/src/components/GitDiff.tsx) · [3 sites](common.md#gitdifftsx) · DiffCode, DiffRow, DiffLines, GitDiff
- [GlobalNoticeStack.tsx](../../../src/renderer/src/components/GlobalNoticeStack.tsx) · [4 sites](common.md#globalnoticestacktsx) · NoticeToast, GlobalNotice, DismissibleErrorNotice, GlobalNoticeHost
- [IconButton.tsx](../../../src/renderer/src/components/IconButton.tsx) · [3 sites](common.md#iconbuttontsx) · IconButton
- [SearchCitation.tsx](../../../src/renderer/src/components/SearchCitation.tsx) · [3 sites](common.md#searchcitationtsx) · SearchCitation
- [SettingSwitch.tsx](../../../src/renderer/src/components/SettingSwitch.tsx) · [1 sites](common.md#settingswitchtsx) · SettingSwitch
- [StreamingMarkdown.tsx](../../../src/renderer/src/components/StreamingMarkdown.tsx) · StreamingMarkdownPart, StreamingMarkdown
- [TextContextMenu.tsx](../../../src/renderer/src/components/TextContextMenu.tsx) · [6 sites](common.md#textcontextmenutsx) · useTextContextMenu, ContextMenuItems, TextContextMenu
- [controlClasses.ts](../../../src/renderer/src/components/controlClasses.ts)
- [fadeStreamingText.ts](../../../src/renderer/src/components/fadeStreamingText.ts) · fadeStreamingText, visit
- [remarkSearchCitations.ts](../../../src/renderer/src/components/remarkSearchCitations.ts) · remarkSearchCitations

## renderer/src/components/conversations

- [AgentsPanel.tsx](../../../src/renderer/src/components/conversations/AgentsPanel.tsx) · AgentsPanel
- [AttachmentPreview.tsx](../../../src/renderer/src/components/conversations/AttachmentPreview.tsx) · [3 sites](conversations.md#attachmentpreviewtsx) · decodeText, TablePreview, MediaPreview, AttachmentPreview
- [ConversationActivityTimeline.tsx](../../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx) · [7 sites](conversations.md#conversationactivitytimelinetsx) · PermissionControls, Activity, ConversationActivityTimeline
- [ConversationHeader.tsx](../../../src/renderer/src/components/conversations/ConversationHeader.tsx) · [1 sites](conversations.md#conversationheadertsx) · ConversationHeader
- [ConversationMethod.tsx](../../../src/renderer/src/components/conversations/ConversationMethod.tsx) · [9 sites](conversations.md#conversationmethodtsx) · CaptureFiles, ConversationMethod
- [ConversationScrollArea.tsx](../../../src/renderer/src/components/conversations/ConversationScrollArea.tsx) · [2 sites](conversations.md#conversationscrollareatsx) · ConversationScrollArea
- [ConversationSidePanels.tsx](../../../src/renderer/src/components/conversations/ConversationSidePanels.tsx) · [7 sites](conversations.md#conversationsidepanelstsx) · SavedAttachmentPreview, ContextField, RunContext, TaskContextHeading, ConversationTaskContext, ChangesByTurn, ConversationChanges, AttachmentList, ConversationFiles
- [DiffPreview.tsx](../../../src/renderer/src/components/conversations/DiffPreview.tsx) · DiffPreview
- [RenameConversationModal.tsx](../../../src/renderer/src/components/conversations/RenameConversationModal.tsx) · [4 sites](conversations.md#renameconversationmodaltsx) · RenameConversationModal
- [TurnView.tsx](../../../src/renderer/src/components/conversations/TurnView.tsx) · [17 sites](conversations.md#turnviewtsx) · TurnPrompt, MessageActions, TurnDiff, StartingStatus, TurnTimer, TurnActivity, TurnAssistantContent, TurnResponse
- [conversationNavigationContext.ts](../../../src/renderer/src/components/conversations/conversationNavigationContext.ts) · useOpenConversation
- [conversationToolSections.tsx](../../../src/renderer/src/components/conversations/conversationToolSections.tsx) · conversationToolSections
- [parseDelimitedTable.ts](../../../src/renderer/src/components/conversations/parseDelimitedTable.ts) · parseDelimitedTable
- [useConversation.ts](../../../src/renderer/src/components/conversations/useConversation.ts) · [1 sites](conversations.md#useconversationts) · startingTurn, useConversation
- [useConversationAction.ts](../../../src/renderer/src/components/conversations/useConversationAction.ts) · [1 sites](conversations.md#useconversationactionts) · useConversationAction
- [useConversationDetails.ts](../../../src/renderer/src/components/conversations/useConversationDetails.ts) · [3 sites](conversations.md#useconversationdetailsts) · watchConversation, useConversationDetails
- [useConversations.ts](../../../src/renderer/src/components/conversations/useConversations.ts) · [2 sites](conversations.md#useconversationsts) · useConversations
- [useLiveConversation.ts](../../../src/renderer/src/components/conversations/useLiveConversation.ts) · useLiveConversation

## renderer/src/components/conversations/composer

- [AttachButton.tsx](../../../src/renderer/src/components/conversations/composer/AttachButton.tsx) · [2 sites](conversations.md#attachbuttontsx) · AttachButton
- [AttachmentPersistence.ts](../../../src/renderer/src/components/conversations/composer/AttachmentPersistence.ts) · [1 sites](conversations.md#attachmentpersistencets) · AttachmentPersistence
- [AttachmentQueue.ts](../../../src/renderer/src/components/conversations/composer/AttachmentQueue.ts) · AttachmentQueue
- [ConversationAttachments.tsx](../../../src/renderer/src/components/conversations/composer/ConversationAttachments.tsx) · [5 sites](conversations.md#conversationattachmentstsx) · FileThumbnail, AttachmentStatus, AttachmentDetails, AttachmentActions, AttachmentCard, ConversationAttachments
- [ConversationComposer.tsx](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx) · [14 sites](conversations.md#conversationcomposertsx) · useMessagePermission, DropOverlay, MessageInput, MessageOptions, ConversationComposer
- [PermissionSelect.tsx](../../../src/renderer/src/components/conversations/composer/PermissionSelect.tsx) · [3 sites](conversations.md#permissionselecttsx) · ReadOnlyLabel, CommandPolicyWarning, PermissionSelect
- [SendButton.tsx](../../../src/renderer/src/components/conversations/composer/SendButton.tsx) · [1 sites](conversations.md#sendbuttontsx) · SendButton
- [WorktreeBar.tsx](../../../src/renderer/src/components/conversations/composer/WorktreeBar.tsx) · [2 sites](conversations.md#worktreebartsx) · WorktreeBar
- [useFileDrop.ts](../../../src/renderer/src/components/conversations/composer/useFileDrop.ts) · [4 sites](conversations.md#usefiledropts) · useFileDrop
- [useMessageAttachments.ts](../../../src/renderer/src/components/conversations/composer/useMessageAttachments.ts) · [1 sites](conversations.md#usemessageattachmentsts) · transferIssue, toAttachments, acceptsFiles, useMessageAttachments
- [useMessageBranch.ts](../../../src/renderer/src/components/conversations/composer/useMessageBranch.ts) · [1 sites](conversations.md#usemessagebranchts) · useMessageBranch
- [useMessageDraft.ts](../../../src/renderer/src/components/conversations/composer/useMessageDraft.ts) · makeMessageGuard, useMessageDraft
- [useMessageSending.ts](../../../src/renderer/src/components/conversations/composer/useMessageSending.ts) · useMessageSending

## renderer/src/components/conversations/stages

- [ConversationActionGroup.tsx](../../../src/renderer/src/components/conversations/stages/ConversationActionGroup.tsx) · ConversationActionGroup
- [ConversationStageActions.tsx](../../../src/renderer/src/components/conversations/stages/ConversationStageActions.tsx) · [6 sites](conversations.md#conversationstageactionstsx) · MethodRestartButton, PlanningActions, ConversationStageActions
- [DifficultyEstimateView.tsx](../../../src/renderer/src/components/conversations/stages/DifficultyEstimateView.tsx) · formatLabel, EstimateMetric, EstimateMetrics, EstimateDetails
- [ImplementationActions.tsx](../../../src/renderer/src/components/conversations/stages/ImplementationActions.tsx) · [6 sites](conversations.md#implementationactionstsx) · useImplementationChanges, useImplementationActions, ViewChanges, ImplementationButtons, ImplementationActions
- [ImplementationPlans.tsx](../../../src/renderer/src/components/conversations/stages/ImplementationPlans.tsx) · [5 sites](conversations.md#implementationplanstsx) · useOpenPlan, usePlanAcceptance, PlanAcceptAction, AcceptPlanButton, PlanActionButtons, PlanActionGroup, RetryConversationButton, ImplementationPlanViewer, PlanAttachment, ImplementationPlans
- [PlanningEstimate.tsx](../../../src/renderer/src/components/conversations/stages/PlanningEstimate.tsx) · [3 sites](conversations.md#planningestimatetsx) · EstimateStatus, PlanningEstimate
- [PlanningModelFields.tsx](../../../src/renderer/src/components/conversations/stages/PlanningModelFields.tsx) · [1 sites](conversations.md#planningmodelfieldstsx) · PlanningModelFields
- [ReviewActions.tsx](../../../src/renderer/src/components/conversations/stages/ReviewActions.tsx) · [2 sites](conversations.md#reviewactionstsx) · useReviewCompletion, ReviewFinishButton, ReviewCompletion, ReviewActions
- [ReviewChangesModal.tsx](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx) · [13 sites](conversations.md#reviewchangesmodaltsx) · useReviewChanges, ReviewChangesActions, ReviewChangesEditor, ReviewChangesModal, ReviewOptions
- [ReviewChecks.tsx](../../../src/renderer/src/components/conversations/stages/ReviewChecks.tsx) · CheckStatus, CheckDetails, ChecksSummary, ChecksList, ReviewChecks
- [StartImplementationModal.tsx](../../../src/renderer/src/components/conversations/stages/StartImplementationModal.tsx) · [3 sites](conversations.md#startimplementationmodaltsx) · useImplementationSelection, ImplementationSelection, StartImplementationModal
- [StartPlanningModal.tsx](../../../src/renderer/src/components/conversations/stages/StartPlanningModal.tsx) · [4 sites](conversations.md#startplanningmodaltsx) · usePlanningSelection, PlanningStartBody, StartPlanningModal
- [StartReviewModal.tsx](../../../src/renderer/src/components/conversations/stages/StartReviewModal.tsx) · [3 sites](conversations.md#startreviewmodaltsx) · ReviewSelection, StartReviewModal
- [StartStageActions.tsx](../../../src/renderer/src/components/conversations/stages/StartStageActions.tsx) · [2 sites](conversations.md#startstageactionstsx) · StartStageActions
- [usePlanningStart.ts](../../../src/renderer/src/components/conversations/stages/usePlanningStart.ts) · usePlanningStart

## renderer/src/components/diagnostics

- [DiagnosticExport.tsx](../../../src/renderer/src/components/diagnostics/DiagnosticExport.tsx) · [2 sites](diagnostics.md#diagnosticexporttsx) · DiagnosticExport
- [DiagnosticNotice.tsx](../../../src/renderer/src/components/diagnostics/DiagnosticNotice.tsx) · [2 sites](diagnostics.md#diagnosticnoticetsx) · DiagnosticNoticeText, DiagnosticNotice
- [DiagnosticsContent.tsx](../../../src/renderer/src/components/diagnostics/DiagnosticsContent.tsx) · [2 sites](diagnostics.md#diagnosticscontenttsx) · DiagnosticActions, DiagnosticRow, DiagnosticsContent
- [diagnosticErrors.ts](../../../src/renderer/src/components/diagnostics/diagnosticErrors.ts) · [3 sites](diagnostics.md#diagnosticerrorsts) · installDiagnosticErrors
- [useDiagnostics.ts](../../../src/renderer/src/components/diagnostics/useDiagnostics.ts) · [3 sites](diagnostics.md#usediagnosticsts) · useDiagnostics
- [useReportDiagnosticContext.ts](../../../src/renderer/src/components/diagnostics/useReportDiagnosticContext.ts) · [2 sites](diagnostics.md#usereportdiagnosticcontextts) · useReportDiagnosticContext

## renderer/src/components/ideas

- [BreakdownFields.tsx](../../../src/renderer/src/components/ideas/BreakdownFields.tsx) · [17 sites](ideas.md#breakdownfieldstsx) · References, TicketReferences, TicketReadOnly, TicketText, MergeDialog, TicketActions, TicketFields, CoverageFields, RequirementCoverage, BreakdownCoverage
- [IdeaBreakdown.tsx](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx) · [16 sites](ideas.md#ideabreakdowntsx) · useBreakdownRequest, BreakdownCommand, BreakdownReviewActions, BreakdownActions, AddTicketButton, TicketCarouselControls, BreakdownTickets, useBreakdownEditor, BreakdownForm, BreakdownEditorStatus, BreakdownEditor, IdeaBreakdown
- [IdeaDelivery.tsx](../../../src/renderer/src/components/ideas/IdeaDelivery.tsx) · [4 sites](ideas.md#ideadeliverytsx) · WorkItemImpactSummary, ImpactAction, WorkItemImpact, SpecificationImpact, IdeaDelivery
- [IdeaDialogs.tsx](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx) · [12 sites](ideas.md#ideadialogstsx) · FindingFields, FindingForm, ProjectAttachment, EditIdeaDialog, DialogContent, IdeaDialogs
- [IdeaDiscussionLimitNotice.tsx](../../../src/renderer/src/components/ideas/IdeaDiscussionLimitNotice.tsx) · IdeaDiscussionLimitNotice
- [IdeaDiscussionSuggestions.tsx](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx) · [12 sites](ideas.md#ideadiscussionsuggestionstsx) · DiscussionRefresh, SuggestionAction, SuggestedFinding, SuggestedFindings, SuggestedQuestionTitle, SuggestedQuestionActions, SuggestedQuestion, SuggestedQuestions, SuggestedAnswer
- [IdeaForm.tsx](../../../src/renderer/src/components/ideas/IdeaForm.tsx) · [4 sites](ideas.md#ideaformtsx) · IdeaFields, IdeaForm, QuestionForm
- [IdeaProjectCreator.tsx](../../../src/renderer/src/components/ideas/IdeaProjectCreator.tsx) · [4 sites](ideas.md#ideaprojectcreatortsx) · useIdeaProjectCreator, IdeaProjectCreator
- [IdeaSidebar.tsx](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx) · [31 sites](ideas.md#ideasidebartsx) · HumanAnswerInput, AnswerFields, QuestionAnswerForm, QuestionAnswer, IdeaNextStep, IdeaIdentity, IdeaOverview, FindingStatusMenu, FindingActions, FindingCard, FindingGroup, IdeaDecisions
- [IdeaSources.tsx](../../../src/renderer/src/components/ideas/IdeaSources.tsx) · [3 sites](ideas.md#ideasourcestsx) · SourceSelect, SourceLinks
- [IdeaSpecification.tsx](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx) · [25 sites](ideas.md#ideaspecificationtsx) · SpecificationTextField, RequirementFields, RequirementList, SpecificationFields, DraftFields, SpecificationDraftMenu, DraftGenerationControls, SpecificationDraftActions, SpecificationStaleNotice, SpecificationDraftBody, SpecificationDraft, SpecificationReview, IdeaSpecification
- [IdeaSpecificationActions.tsx](../../../src/renderer/src/components/ideas/IdeaSpecificationActions.tsx) · [2 sites](ideas.md#ideaspecificationactionstsx) · IdeaSpecificationActions
- [SpecificationComparison.tsx](../../../src/renderer/src/components/ideas/SpecificationComparison.tsx) · [7 sites](ideas.md#specificationcomparisontsx) · ChangedText, ComparedText, ComparedRequirements, ComparedContext, RevisionContent, ComparisonLegend, SpecificationComparison
- [SpecificationDocument.tsx](../../../src/renderer/src/components/ideas/SpecificationDocument.tsx) · [1 sites](ideas.md#specificationdocumenttsx) · specificationMarkdown, SpecificationDocument
- [StageModelSelect.tsx](../../../src/renderer/src/components/ideas/StageModelSelect.tsx) · [1 sites](ideas.md#stagemodelselecttsx) · StageModelSelect
- [breakdownForms.ts](../../../src/renderer/src/components/ideas/breakdownForms.ts) · readBreakdown, mergeTickets
- [ideaForms.ts](../../../src/renderer/src/components/ideas/ideaForms.ts) · sourceKey, readSources, readSpecification
- [ideaViewProps.ts](../../../src/renderer/src/components/ideas/ideaViewProps.ts)
- [specificationDiff.ts](../../../src/renderer/src/components/ideas/specificationDiff.ts) · specificationDiff
- [useIdeaDiscussion.ts](../../../src/renderer/src/components/ideas/useIdeaDiscussion.ts) · [2 sites](ideas.md#useideadiscussionts) · useIdeaDiscussion
- [useIdeas.ts](../../../src/renderer/src/components/ideas/useIdeas.ts) · [2 sites](ideas.md#useideasts) · useIdeas
- [useSpecificationDraft.ts](../../../src/renderer/src/components/ideas/useSpecificationDraft.ts) · useSpecificationDraft
- [useSpecificationGeneration.ts](../../../src/renderer/src/components/ideas/useSpecificationGeneration.ts) · [2 sites](ideas.md#usespecificationgenerationts) · useSpecificationGeneration
- [useStageTarget.ts](../../../src/renderer/src/components/ideas/useStageTarget.ts) · useStageTarget

## renderer/src/components/modelTargets

- [ModelPicker.tsx](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx) · [14 sites](modelTargets.md#modelpickertsx) · targetValue, selectedIcon, ModelOption, ModelSearch, ModelProviderHeader, ModelProviderGroup, ModelProviderGroups, ModelTrigger, ModelPickerContent, ModelPicker
- [ModelTargetSelect.tsx](../../../src/renderer/src/components/modelTargets/ModelTargetSelect.tsx) · [2 sites](modelTargets.md#modeltargetselecttsx) · effortLabel, ModelTargetSelect
- [OpenCodeIcon.tsx](../../../src/renderer/src/components/modelTargets/OpenCodeIcon.tsx) · OpenCodeIcon
- [conversationSelectAppearance.ts](../../../src/renderer/src/components/modelTargets/conversationSelectAppearance.ts) · conversationSelectWidth
- [modelTargetName.ts](../../../src/renderer/src/components/modelTargets/modelTargetName.ts) · modelTargetName
- [providerRequests.ts](../../../src/renderer/src/components/modelTargets/providerRequests.ts) · providerRequests
- [useModelTargets.ts](../../../src/renderer/src/components/modelTargets/useModelTargets.ts) · useModelTargets
- [useProviderStatuses.ts](../../../src/renderer/src/components/modelTargets/useProviderStatuses.ts) · [3 sites](modelTargets.md#useproviderstatusests) · useProviderStatuses

## renderer/src/components/projects

- [NewProjectModal.tsx](../../../src/renderer/src/components/projects/NewProjectModal.tsx) · [12 sites](projects.md#newprojectmodaltsx) · ProjectCreationFields, useProjectCreation, NewProjectForm, NewProjectModal
- [ProjectChecksInput.tsx](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx) · [14 sites](projects.md#projectchecksinputtsx) · CheckFields, DiscardCheckModal, CheckEditor, CheckRow, ChecksTable, ProjectChecksInput
- [ProjectColorInput.tsx](../../../src/renderer/src/components/projects/ProjectColorInput.tsx) · [7 sites](projects.md#projectcolorinputtsx) · ProjectColorInput
- [ProjectFormFields.tsx](../../../src/renderer/src/components/projects/ProjectFormFields.tsx) · [3 sites](projects.md#projectformfieldstsx) · ProjectFormFields
- [ProjectSkillCatalog.tsx](../../../src/renderer/src/components/projects/ProjectSkillCatalog.tsx) · [2 sites](projects.md#projectskillcatalogtsx) · SkillDisclosure, skillAvailability, SkillStatus, SkillDiagnosticDetails, SkillDiagnosticRow, SkillCatalogFilters, ProjectSkillCatalog
- [ProjectSkillPreset.tsx](../../../src/renderer/src/components/projects/ProjectSkillPreset.tsx) · [6 sites](projects.md#projectskillpresettsx) · PresetSkillChoice, StepField, StepHeading, PresetStep, PresetRequirements, PresetSummary, PresetSelector, PresetDetails, useProjectSkillPreset, ProjectSkillPreset
- [ProjectStandardsInput.tsx](../../../src/renderer/src/components/projects/ProjectStandardsInput.tsx) · [3 sites](projects.md#projectstandardsinputtsx) · StandardFileEntry, ProjectStandardsInput
- [RepositoryCreationFields.tsx](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx) · [8 sites](projects.md#repositorycreationfieldstsx) · DirectoryBrowseButton, RepositoryDirectoryInput, RepositoryNameInput
- [getProjectColorSwatches.ts](../../../src/renderer/src/components/projects/getProjectColorSwatches.ts) · getProjectColorSwatches
- [useProjectEditor.ts](../../../src/renderer/src/components/projects/useProjectEditor.ts) · sameDraft, useProjectEditor
- [useProjects.ts](../../../src/renderer/src/components/projects/useProjects.ts) · [3 sites](projects.md#useprojectsts) · useProjects

## renderer/src/components/richTextEditor

- [EditorControls.tsx](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx) · [21 sites](richTextEditor.md#editorcontrolstsx) · shortcut, EditorAction, EditorToolbarActions, HeadingMenu, getDecorationActions, getListActions, getBlockActions, EditorToolbar, MarkdownCopy, EditorControls
- [MarkdownTextInput.ts](../../../src/renderer/src/components/richTextEditor/MarkdownTextInput.ts) · createMarks
- [RichTextEditor.tsx](../../../src/renderer/src/components/richTextEditor/RichTextEditor.tsx) · [2 sites](richTextEditor.md#richtexteditortsx) · EditorPlaceholder, skillMenuKey, RichTextEditor
- [SkillMention.ts](../../../src/renderer/src/components/richTextEditor/SkillMention.ts)
- [SkillMenu.tsx](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx) · [7 sites](richTextEditor.md#skillmenutsx) · useSkillAutocomplete, SkillOption, SkillMenuContent, SkillMenu
- [editorEvents.tsx](../../../src/renderer/src/components/richTextEditor/editorEvents.tsx) · continueList, handleSendKey, loadMarkdownPaste, pasteMarkdown
- [markdownToHtml.tsx](../../../src/renderer/src/components/richTextEditor/markdownToHtml.tsx) · markdownToHtml
- [skillSearch.ts](../../../src/renderer/src/components/richTextEditor/skillSearch.ts) · skillTrigger, searchSkills
- [useConversationSkills.ts](../../../src/renderer/src/components/richTextEditor/useConversationSkills.ts) · [2 sites](richTextEditor.md#useconversationskillsts) · useConversationSkills
- [useDescriptionEditor.ts](../../../src/renderer/src/components/richTextEditor/useDescriptionEditor.ts) · [1 sites](richTextEditor.md#usedescriptioneditorts) · useDescriptionEditor

## renderer/src/components/settings

- [AppUpdateButton.tsx](../../../src/renderer/src/components/settings/AppUpdateButton.tsx) · [1 sites](settings.md#appupdatebuttontsx) · AppUpdateButton
- [FontPreference.tsx](../../../src/renderer/src/components/settings/FontPreference.tsx) · [1 sites](settings.md#fontpreferencetsx) · FontPreference
- [ModelRecommendationModal.tsx](../../../src/renderer/src/components/settings/ModelRecommendationModal.tsx) · [3 sites](settings.md#modelrecommendationmodaltsx) · targetLabel, RecommendationRows, ModelRecommendationModal
- [ModelRecommendationPrompt.tsx](../../../src/renderer/src/components/settings/ModelRecommendationPrompt.tsx) · [1 sites](settings.md#modelrecommendationprompttsx) · checksSettled, ModelRecommendationPrompt
- [PreferenceControl.tsx](../../../src/renderer/src/components/settings/PreferenceControl.tsx) · [11 sites](settings.md#preferencecontroltsx) · StageModelPreference, PreferenceInput, PreferenceHeader, PreferenceControl
- [ProviderSettings.tsx](../../../src/renderer/src/components/settings/ProviderSettings.tsx) · [20 sites](settings.md#providersettingstsx) · ProviderHealth, ProviderHeader, AllowanceStatus, ProviderDiagnostics, ProviderDisclosure, ProviderLocation, ProviderEnabled, RuntimeConfig, ModelConfig, ProviderConfigForm, CredentialControls, ProviderActions, ProviderDetails, ProviderCard, ProviderTabs, ProviderCards
- [RecommendedModelsAction.tsx](../../../src/renderer/src/components/settings/RecommendedModelsAction.tsx) · [2 sites](settings.md#recommendedmodelsactiontsx) · RecommendedModelsAction
- [SettingsContent.tsx](../../../src/renderer/src/components/settings/SettingsContent.tsx) · [16 sites](settings.md#settingscontenttsx) · PreferenceSection, PreferenceList, PreferencePanel, SettingsTabList, useSelectedTab, SettingsPanels, SettingsHeader, ResetSavedData, SettingsBody, ConfirmationActions, UnsavedConfirmation, SettingsContent
- [SettingsDialog.tsx](../../../src/renderer/src/components/settings/SettingsDialog.tsx) · [5 sites](settings.md#settingsdialogtsx) · useSettingsDialog, SettingsDialog
- [SettingsDialogContent.tsx](../../../src/renderer/src/components/settings/SettingsDialogContent.tsx) · [1 sites](settings.md#settingsdialogcontenttsx) · SettingsDialogContent
- [SettingsJson.tsx](../../../src/renderer/src/components/settings/SettingsJson.tsx) · [5 sites](settings.md#settingsjsontsx) · JsonActions, JsonEditor, SettingsJson
- [SettingsProvider.tsx](../../../src/renderer/src/components/settings/SettingsProvider.tsx) · SettingsProvider
- [UpdatesContent.tsx](../../../src/renderer/src/components/settings/UpdatesContent.tsx) · [4 sites](settings.md#updatescontenttsx) · appUpdateMessage, AppUpdateSection, ProviderUpdateRow, ProviderUpdateSection, UpdatesContent
- [UsageLimit.tsx](../../../src/renderer/src/components/settings/UsageLimit.tsx) · [1 sites](settings.md#usagelimittsx) · UsageLimit
- [UsagePanel.tsx](../../../src/renderer/src/components/settings/UsagePanel.tsx) · [1 sites](settings.md#usagepaneltsx) · unavailableReason, ProviderUsage, useProviderUsage, UsagePanel
- [fonts.ts](../../../src/renderer/src/components/settings/fonts.ts) · discoverSystemFonts, fontOptions, matching
- [preferenceFields.ts](../../../src/renderer/src/components/settings/preferenceFields.ts)
- [usageWindows.ts](../../../src/renderer/src/components/settings/usageWindows.ts) · windowName, usageWindows
- [useAppUpdate.ts](../../../src/renderer/src/components/settings/useAppUpdate.ts) · [2 sites](settings.md#useappupdatets) · useAppUpdate
- [usePreferenceDraft.ts](../../../src/renderer/src/components/settings/usePreferenceDraft.ts) · usePreferenceDraft
- [useProviderDrafts.ts](../../../src/renderer/src/components/settings/useProviderDrafts.ts) · useProviderDrafts
- [useSystemFonts.ts](../../../src/renderer/src/components/settings/useSystemFonts.ts) · useSystemFonts

## renderer/src/components/sidebar

- [SearchModal.tsx](../../../src/renderer/src/components/sidebar/SearchModal.tsx) · [15 sites](sidebar.md#searchmodaltsx) · SearchScopeSelector, SearchResultRow, getResults, SearchControls, SearchResults, useConversationMatches, SearchModal
- [Sidebar.tsx](../../../src/renderer/src/components/sidebar/Sidebar.tsx) · [8 sites](sidebar.md#sidebartsx) · SidebarSearch, useSearchShortcut, moveRowFocus, Sidebar
- [SidebarConversations.tsx](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx) · [12 sites](sidebar.md#sidebarconversationstsx) · initials, ConversationStatus, ConversationRow, ConversationGroup, ConversationsHeader, useSeenMessages, SidebarConversations
- [SidebarFooter.tsx](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx) · [8 sites](sidebar.md#sidebarfootertsx) · UsageButton, InboxButton, SidebarFooter
- [SidebarIdeas.tsx](../../../src/renderer/src/components/sidebar/SidebarIdeas.tsx) · [7 sites](sidebar.md#sidebarideastsx) · IdeaRow, IdeaGroup, IdeasHeading, IdeasList, SidebarIdeas
- [SidebarNavigationRow.tsx](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx) · [6 sites](sidebar.md#sidebarnavigationrowtsx) · navigationEvents, NavigationRow
- [SidebarProjects.tsx](../../../src/renderer/src/components/sidebar/SidebarProjects.tsx) · [4 sites](sidebar.md#sidebarprojectstsx) · ProjectRow, SidebarProjects
- [SidebarSplit.tsx](../../../src/renderer/src/components/sidebar/SidebarSplit.tsx) · [2 sites](sidebar.md#sidebarsplittsx) · clampSplit, ResizeHandle, SidebarSplit
- [sidebarIdeaGroups.ts](../../../src/renderer/src/components/sidebar/sidebarIdeaGroups.ts) · sidebarIdeaEntries, sidebarIdeaGroups
- [sidebarState.ts](../../../src/renderer/src/components/sidebar/sidebarState.ts) · avatarTextColor, latestMessage, needsAttention, getConversationState
- [useExpandedRows.ts](../../../src/renderer/src/components/sidebar/useExpandedRows.ts) · useExpandedRows

## renderer/src/components/terminal

- [TerminalCommandsMenu.tsx](../../../src/renderer/src/components/terminal/TerminalCommandsMenu.tsx) · [5 sites](terminal.md#terminalcommandsmenutsx) · TerminalMenuItem, TerminalCommandItem, TerminalCommandsMenu
- [TerminalInstance.ts](../../../src/renderer/src/components/terminal/TerminalInstance.ts) · [9 sites](terminal.md#terminalinstancets) · openLink, TerminalInstance
- [TerminalPanel.tsx](../../../src/renderer/src/components/terminal/TerminalPanel.tsx) · [23 sites](terminal.md#terminalpaneltsx) · terminalControlLabel, TerminalAction, TerminalPane, TerminalName, TerminalTargetActions, TerminalNavigationEntry, TerminalNavigationGroup, TerminalNavigation, TerminalShellPicker, TerminalSessionActions, TerminalPanelActions, TerminalToolbar, TerminalGroups, TerminalPanel
- [terminalScrollActions.ts](../../../src/renderer/src/components/terminal/terminalScrollActions.ts)
- [terminalShortcuts.ts](../../../src/renderer/src/components/terminal/terminalShortcuts.ts) · isPanelToggle, globalTerminalCommand
- [useTerminalKeyboard.ts](../../../src/renderer/src/components/terminal/useTerminalKeyboard.ts) · [1 sites](terminal.md#useterminalkeyboardts) · shortcutCommand, scrollAction, useTerminalKeyboard
- [useTerminalMenuCommands.ts](../../../src/renderer/src/components/terminal/useTerminalMenuCommands.ts) · focusedTerminal, useTerminalMenuCommands
- [useTerminalShells.ts](../../../src/renderer/src/components/terminal/useTerminalShells.ts) · [1 sites](terminal.md#useterminalshellsts) · useTerminalShells
- [useTerminals.ts](../../../src/renderer/src/components/terminal/useTerminals.ts) · useTerminals

## renderer/src/components/workItems

- [CreateWorkItemModal.tsx](../../../src/renderer/src/components/workItems/CreateWorkItemModal.tsx) · [7 sites](workItems.md#createworkitemmodaltsx) · ProjectPicker, useWorkItemCreator, CreationFields, CreateWorkItemModal
- [KanbanBoard.tsx](../../../src/renderer/src/components/workItems/KanbanBoard.tsx) · [10 sites](workItems.md#kanbanboardtsx) · WorkItemDetails, KanbanCard, ColumnLabel, ColumnHeader, KanbanColumn, isAfterOverItem, useKanbanDrag, KanbanColumns, KanbanBoard
- [KanbanOverview.tsx](../../../src/renderer/src/components/workItems/KanbanOverview.tsx) · KanbanStageCounts, KanbanOverview
- [WorkItemAssistanceToggle.tsx](../../../src/renderer/src/components/workItems/WorkItemAssistanceToggle.tsx) · [1 sites](workItems.md#workitemassistancetoggletsx) · WorkItemAssistanceToggle
- [WorkItemContentFields.tsx](../../../src/renderer/src/components/workItems/WorkItemContentFields.tsx) · [6 sites](workItems.md#workitemcontentfieldstsx) · WorkItemStatus, WorkItemDescriptionField, WorkItemContentFields
- [WorkItemConversations.tsx](../../../src/renderer/src/components/workItems/WorkItemConversations.tsx) · [1 sites](workItems.md#workitemconversationstsx) · WorkItemConversations
- [WorkItemFormFields.tsx](../../../src/renderer/src/components/workItems/WorkItemFormFields.tsx) · [3 sites](workItems.md#workitemformfieldstsx) · WorkItemFormFields
- [WorkItemNameInput.tsx](../../../src/renderer/src/components/workItems/WorkItemNameInput.tsx) · [1 sites](workItems.md#workitemnameinputtsx) · WorkItemNameInput
- [WorkItemSource.tsx](../../../src/renderer/src/components/workItems/WorkItemSource.tsx) · WorkItemSource
- [WorkItemStage.tsx](../../../src/renderer/src/components/workItems/WorkItemStage.tsx) · [1 sites](workItems.md#workitemstagetsx) · WorkItemStage
- [WorkItemStatusPicker.tsx](../../../src/renderer/src/components/workItems/WorkItemStatusPicker.tsx) · [3 sites](workItems.md#workitemstatuspickertsx) · statusLabel, StatusBadge, WorkItemStatusPicker
- [WorkItemTimeline.tsx](../../../src/renderer/src/components/workItems/WorkItemTimeline.tsx) · [4 sites](workItems.md#workitemtimelinetsx) · TimelineEntry, TimelineLevelSelect, WorkItemTimeline
- [useWorkItemEditor.ts](../../../src/renderer/src/components/workItems/useWorkItemEditor.ts) · useWorkItemEditor

## renderer/src/components/workbench

- [SessionPersistence.ts](../../../src/renderer/src/components/workbench/SessionPersistence.ts) · SessionPersistence
- [SettleTimer.ts](../../../src/renderer/src/components/workbench/SettleTimer.ts) · [2 sites](workbench.md#settletimerts) · SettleTimer
- [SupportingPanelMount.tsx](../../../src/renderer/src/components/workbench/SupportingPanelMount.tsx) · SupportingPanelMount
- [TabStripOverflow.tsx](../../../src/renderer/src/components/workbench/TabStripOverflow.tsx) · [2 sites](workbench.md#tabstripoverflowtsx) · TabStripScrollButtons
- [UnsavedTabModal.tsx](../../../src/renderer/src/components/workbench/UnsavedTabModal.tsx) · [7 sites](workbench.md#unsavedtabmodaltsx) · UnsavedTabActions, useUnsavedTabSave, FloatingWindowModal, UnsavedTabModal
- [WorkbenchCommands.ts](../../../src/renderer/src/components/workbench/WorkbenchCommands.ts) · WorkbenchCommands
- [WorkbenchEditors.tsx](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx) · [16 sites](workbench.md#workbencheditorstsx) · regionStyle, splitHandlers, SplitHandle, DropHighlight, useWorkbenchDrop, EditorGroupToolbar, EditorGroupFrame, TabViews, EditorContents, WorkbenchEditors
- [WorkbenchGroupControls.tsx](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx) · [10 sites](workbench.md#workbenchgroupcontrolstsx) · TabOrderActions, GroupLayoutActions, GroupWindowActions, ArrangeActions, WorkbenchGroupControls
- [WorkbenchSessionStore.ts](../../../src/renderer/src/components/workbench/WorkbenchSessionStore.ts) · WorkbenchSessionStore
- [WorkbenchTabMenu.tsx](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx) · [13 sites](workbench.md#workbenchtabmenutsx) · WorkbenchMenuItem, WorkbenchSplitActions, CloseActions, TabViewActions, WorkbenchTabMenu
- [WorkbenchTabPane.tsx](../../../src/renderer/src/components/workbench/WorkbenchTabPane.tsx) · [1 sites](workbench.md#workbenchtabpanetsx) · useTabSupportingPanel, useTabControls, WorkbenchTabPane
- [WorkbenchTabStrip.tsx](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx) · [22 sites](workbench.md#workbenchtabstriptsx) · TabCloseButton, usePinnedTabOffset, useWorkbenchTabDrag, WorkbenchTabIcon, WorkbenchTabLabel, WorkbenchTabButton, TabDropPreview, useWorkbenchTabStrip, tabOverflowStyle, WorkbenchTabStrip
- [supportingPanelContext.ts](../../../src/renderer/src/components/workbench/supportingPanelContext.ts) · useSupportingPanel
- [tabContext.tsx](../../../src/renderer/src/components/workbench/tabContext.tsx) · useTabActive, useTabValue, useTabDraft, useTabGuard
- [tabLayout.ts](../../../src/renderer/src/components/workbench/tabLayout.ts) · workbenchRegions, splitSide
- [useEditingRequest.ts](../../../src/renderer/src/components/workbench/useEditingRequest.ts) · [1 sites](workbench.md#useeditingrequestts) · useEditingRequest
- [usePaneScrollRestoration.ts](../../../src/renderer/src/components/workbench/usePaneScrollRestoration.ts) · usePaneScrollRestoration
- [useSettings.ts](../../../src/renderer/src/components/workbench/useSettings.ts) · [3 sites](workbench.md#usesettingsts) · useSettingsState, useSettings
- [useTabCommands.ts](../../../src/renderer/src/components/workbench/useTabCommands.ts) · useTabCommands
- [useTabDetach.ts](../../../src/renderer/src/components/workbench/useTabDetach.ts) · [1 sites](workbench.md#usetabdetachts) · useTabDetach
- [useTabGuards.ts](../../../src/renderer/src/components/workbench/useTabGuards.ts) · [1 sites](workbench.md#usetabguardsts) · useTabGuards
- [useTabStripOverflow.ts](../../../src/renderer/src/components/workbench/useTabStripOverflow.ts) · [2 sites](workbench.md#usetabstripoverflowts) · useTabStripOverflow
- [useWindowClose.ts](../../../src/renderer/src/components/workbench/useWindowClose.ts) · [2 sites](workbench.md#usewindowclosets) · useWindowClose
- [useWorkbenchCommands.ts](../../../src/renderer/src/components/workbench/useWorkbenchCommands.ts) · [1 sites](workbench.md#useworkbenchcommandsts) · useWorkbenchCommands, useWorkbenchCommand
- [useWorkbenchEditing.ts](../../../src/renderer/src/components/workbench/useWorkbenchEditing.ts) · [2 sites](workbench.md#useworkbencheditingts) · registerRichEditor, useWorkbenchEditing
- [useWorkbenchSession.ts](../../../src/renderer/src/components/workbench/useWorkbenchSession.ts) · [1 sites](workbench.md#useworkbenchsessionts) · workbenchSessionId, saveWorkbenchSession, useWorkbenchSession
- [useWorkbenchTabKeyboard.ts](../../../src/renderer/src/components/workbench/useWorkbenchTabKeyboard.ts) · [1 sites](workbench.md#useworkbenchtabkeyboardts) · chordAction, reorder, focusNumberedGroup, commandAction, shortcutAction, useWorkbenchTabKeyboard
- [useWorkbenchTabs.ts](../../../src/renderer/src/components/workbench/useWorkbenchTabs.ts) · [2 sites](workbench.md#useworkbenchtabsts) · useWorkbenchTabs
- [workbenchActions.ts](../../../src/renderer/src/components/workbench/workbenchActions.ts) · adjacentGroup, closeCandidates, closeWorkbenchTabs, reopenTab, pinTab, selectTab, applyPreset, toggleGroupLock
- [workbenchCommandDefinitions.ts](../../../src/renderer/src/components/workbench/workbenchCommandDefinitions.ts) · getCommandDefinition
- [workbenchDragHandlers.ts](../../../src/renderer/src/components/workbench/workbenchDragHandlers.ts) · detachOutsideWindow
- [workbenchRecordsContext.ts](../../../src/renderer/src/components/workbench/workbenchRecordsContext.ts) · useWorkbenchRecords
- [workbenchStorage.ts](../../../src/renderer/src/components/workbench/workbenchStorage.ts) · openWorkbenchDatabase, referencedAttachments, deleteUnreferencedAttachments, writeAttachments, readAttachments

## renderer/src/components/workspaceTools

- [WorkspaceBrowser.tsx](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx) · [14 sites](workspaceTools.md#workspacebrowsertsx) · useBrowserEvents, BrowserPage, BrowserAddress, BrowserAction, browserActions, BrowserActions, BrowserContent, browserTarget, WorkspaceBrowser
- [WorkspaceDiff.tsx](../../../src/renderer/src/components/workspaceTools/WorkspaceDiff.tsx) · [3 sites](workspaceTools.md#workspacedifftsx) · diffSections, RepositoryDiff, DiffControls, WorkspaceDiff
- [WorkspaceFiles.tsx](../../../src/renderer/src/components/workspaceTools/WorkspaceFiles.tsx) · [3 sites](workspaceTools.md#workspacefilestsx) · WorkspaceFilePreview, DirectoryEntry, FileEntry, FileTree, WorkspaceFiles
- [useWorkspaceQuery.ts](../../../src/renderer/src/components/workspaceTools/useWorkspaceQuery.ts) · [1 sites](workspaceTools.md#useworkspacequeryts) · useWorkspaceQuery

## renderer/src/integrations

- [IntegrationAccountCard.tsx](../../../src/renderer/src/integrations/IntegrationAccountCard.tsx) · IntegrationAccountCard
- [IntegrationSettings.tsx](../../../src/renderer/src/integrations/IntegrationSettings.tsx) · IntegrationSettings
- [WorkItemCreationMenu.tsx](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx) · [10 sites](common.md#workitemcreationmenutsx) · canImport, CreationDropdown, WorkItemImportModals, WorkItemCreationMenu

## renderer/src/integrations/clickup

- [ClickUpAccountSettings.tsx](../../../src/renderer/src/integrations/clickup/ClickUpAccountSettings.tsx) · [6 sites](clickup.md#clickupaccountsettingstsx) · TokenForm, ClickUpConnectedAccount, ClickUpConnectForm, ClickUpAccountSettings
- [ClickUpBoardRefresh.tsx](../../../src/renderer/src/integrations/clickup/ClickUpBoardRefresh.tsx) · [1 sites](clickup.md#clickupboardrefreshtsx) · ClickUpBoardRefresh
- [ClickUpDeliveryEvidence.tsx](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx) · [9 sites](clickup.md#clickupdeliveryevidencetsx) · BlockerLinks, DeliveryReview, DeliveryForm, DeliveryHistory, ClickUpDeliveryEvidence
- [ClickUpLinkForm.tsx](../../../src/renderer/src/integrations/clickup/ClickUpLinkForm.tsx) · [3 sites](clickup.md#clickuplinkformtsx) · ClickUpLinkForm
- [ClickUpListConnect.tsx](../../../src/renderer/src/integrations/clickup/ClickUpListConnect.tsx) · [3 sites](clickup.md#clickuplistconnecttsx) · ClickUpListConnect
- [ClickUpProjectLists.tsx](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx) · [8 sites](clickup.md#clickupprojectliststsx) · addLists, AddList, RemoveListModal, RemoveList, ListRow, ClickUpProjectLists
- [ClickUpProjectSettings.tsx](../../../src/renderer/src/integrations/clickup/ClickUpProjectSettings.tsx) · [4 sites](clickup.md#clickupprojectsettingstsx) · CommentPermission, SyncOptions, NativePRHelp, ConnectedOptions, BindingForm, ClickUpProjectSettings
- [ClickUpScopeActions.tsx](../../../src/renderer/src/integrations/clickup/ClickUpScopeActions.tsx) · [4 sites](clickup.md#clickupscopeactionstsx) · restoreCommand, ClickUpScopeActions
- [ClickUpTaskImport.tsx](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx) · [8 sites](clickup.md#clickuptaskimporttsx) · ImportTaskInput, ImportForm, ClickUpImportModal, ClickUpTaskImport
- [ClickUpWorkItem.tsx](../../../src/renderer/src/integrations/clickup/ClickUpWorkItem.tsx) · ClickUpWorkItem
- [IdeaClickUp.tsx](../../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx) · [6 sites](clickup.md#ideaclickuptsx) · IdeaBatchPublication, ScopeProposal, IdeaScopeProposals, IdeaClickUp
- [parseClickUpLists.ts](../../../src/renderer/src/integrations/clickup/parseClickUpLists.ts) · parseClickUpLists
- [parseClickUpTask.ts](../../../src/renderer/src/integrations/clickup/parseClickUpTask.ts) · parseClickUpTask

## renderer/src/integrations/github

- [GitHubAccountSettings.tsx](../../../src/renderer/src/integrations/github/GitHubAccountSettings.tsx) · [4 sites](github.md#githubaccountsettingstsx) · GitHubCliAccount, GitHubCliStatus, GitHubAccountDetails, GitHubAccountSettings
- [GitHubActionModal.tsx](../../../src/renderer/src/integrations/github/GitHubActionModal.tsx) · [2 sites](github.md#githubactionmodaltsx) · GitHubActionModal
- [GitHubBranchPublicationResource.ts](../../../src/renderer/src/integrations/github/GitHubBranchPublicationResource.ts) · [5 sites](github.md#githubbranchpublicationresourcets) · GitHubBranchPublicationResource
- [GitHubCreatePullRequestModal.tsx](../../../src/renderer/src/integrations/github/GitHubCreatePullRequestModal.tsx) · [6 sites](github.md#githubcreatepullrequestmodaltsx) · PullRequestFields, usePullRequestCreation, TargetBranches, CreatedPullRequest, PullRequestForm, GitHubCreatePullRequestModal
- [GitHubIssuesProjectSettings.tsx](../../../src/renderer/src/integrations/github/GitHubIssuesProjectSettings.tsx) · [6 sites](github.md#githubissuesprojectsettingstsx) · useRepositorySelection, RepositorySave, RepositorySelection, IssueProgressLabels, IssueImport, IssueExport, IssueSettings, GitHubIssuesProjectSettings
- [GitHubMergeControls.tsx](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx) · [9 sites](github.md#githubmergecontrolstsx) · Explained, MergeMethodMenu, MergeButton, AutoMergeButton, MergeStatus, GitHubMergeControls
- [GitHubProjectSettings.tsx](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx) · [18 sites](github.md#githubprojectsettingstsx) · BranchDiscoveryStatus, TargetBranchStatus, TargetBranchFields, MergeMethodField, AutoMergeField, RepositoryDropdown, RepositorySelect, RepositoryFormControls, RepositorySettingsForm, ProjectRepositorySettings, GitHubProjectSettings
- [GitHubProjectSync.tsx](../../../src/renderer/src/integrations/github/GitHubProjectSync.tsx) · ProjectSync, GitHubProjectSync
- [GitHubPublicationSummary.tsx](../../../src/renderer/src/integrations/github/GitHubPublicationSummary.tsx) · [1 sites](github.md#githubpublicationsummarytsx) · SummaryDetail, CommitFile, CommitHeader, CommitCards, GitHubPublicationSummary
- [GitHubPublishModal.tsx](../../../src/renderer/src/integrations/github/GitHubPublishModal.tsx) · [2 sites](github.md#githubpublishmodaltsx) · BranchPublication, GitHubPublishModal
- [GitHubPullRequestPicker.tsx](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx) · [12 sites](github.md#githubpullrequestpickertsx) · PullRequestSelection, SelectedPullRequest, NewPullRequest, PullRequestResults, PullRequestPickerContent, PullRequestPickerDialog, GitHubPullRequestPicker
- [GitHubPullRequestTarget.tsx](../../../src/renderer/src/integrations/github/GitHubPullRequestTarget.tsx) · [2 sites](github.md#githubpullrequesttargettsx) · GitHubPullRequestTarget
- [GitHubReviewOverrideModal.tsx](../../../src/renderer/src/integrations/github/GitHubReviewOverrideModal.tsx) · [3 sites](github.md#githubreviewoverridemodaltsx) · GitHubReviewOverrideModal
- [GitHubSetup.tsx](../../../src/renderer/src/integrations/github/GitHubSetup.tsx) · [5 sites](github.md#githubsetuptsx) · GitHubSetupDialog, GitHubSetup
- [GitHubSignIn.tsx](../../../src/renderer/src/integrations/github/GitHubSignIn.tsx) · [5 sites](github.md#githubsignintsx) · SignInInstructions, SignInTerminal, SignInDialog, GitHubSignIn
- [GitHubStatusBadge.tsx](../../../src/renderer/src/integrations/github/GitHubStatusBadge.tsx) · StatusBadge, GitHubBranchStatusBadge, GitHubPullRequestStatusBadge
- [GitHubWorkItem.tsx](../../../src/renderer/src/integrations/github/GitHubWorkItem.tsx) · [2 sites](github.md#githubworkitemtsx) · PullRequestDetails, WorkItemGitHubStatus, GitHubWorkItem, GitHubPullRequestPanel
- [GitHubWorkItemControls.tsx](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx) · [17 sites](github.md#githubworkitemcontrolstsx) · GitHubStatusRow, GitHubBranchRow, PrimaryAction, SummaryActions, PublishedActions, PublicationFeedback, ReviewOverrideAction, PublicationActions, GitHubPublicationControls
- [GitHubWorkItemSummary.tsx](../../../src/renderer/src/integrations/github/GitHubWorkItemSummary.tsx) · [2 sites](github.md#githubworkitemsummarytsx) · SummaryStatus, OpenDetailsButton, GitHubWorkItemSummary
- [IssueBrowser.tsx](../../../src/renderer/src/integrations/github/IssueBrowser.tsx) · [23 sites](github.md#issuebrowsertsx) · SearchFilters, BrowserSearch, BrowserPagination, BrowserIssueRow, BrowserResults, IssueReferenceInput, useIssueBrowserSession, SelectedIssueContent, IssueBrowserContent, IssueBrowserModal, IssueBrowser, IssueBoardRefresh
- [branchPublicationLabels.ts](../../../src/renderer/src/integrations/github/branchPublicationLabels.ts)
- [useGitHub.ts](../../../src/renderer/src/integrations/github/useGitHub.ts) · [5 sites](github.md#usegithubts) · useGitHubResource, useGitHubAction
- [useGitHubBranchPublication.ts](../../../src/renderer/src/integrations/github/useGitHubBranchPublication.ts) · [1 sites](github.md#usegithubbranchpublicationts) · resource, useGitHubBranchPublication
- [useGitHubProjectForm.ts](../../../src/renderer/src/integrations/github/useGitHubProjectForm.ts) · [1 sites](github.md#usegithubprojectformts) · useGitHubProjectForm
- [useGitHubRepository.ts](../../../src/renderer/src/integrations/github/useGitHubRepository.ts) · [2 sites](github.md#usegithubrepositoryts) · useGitHubRepository
- [useGitHubSignInTerminal.ts](../../../src/renderer/src/integrations/github/useGitHubSignInTerminal.ts) · [1 sites](github.md#usegithubsigninterminalts) · useGitHubSignInTerminal
- [useGitHubWorkItem.ts](../../../src/renderer/src/integrations/github/useGitHubWorkItem.ts) · useGitHubWorkItem
- [usePublicationReadiness.ts](../../../src/renderer/src/integrations/github/usePublicationReadiness.ts) · [1 sites](github.md#usepublicationreadinessts) · publicationBlocker, usePublicationReadiness

## renderer/src/integrations/taskSources

- [AssigneePicker.tsx](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx) · [8 sites](taskSources.md#assigneepickertsx) · AssigneeOption, AssigneeChoices, AssigneeActions, AssigneeTarget, AssigneePicker
- [ListSyncFields.tsx](../../../src/renderer/src/integrations/taskSources/ListSyncFields.tsx) · [3 sites](taskSources.md#listsyncfieldstsx) · StatusMappingRow, saveList, ListSyncFields
- [PendingChanges.tsx](../../../src/renderer/src/integrations/taskSources/PendingChanges.tsx) · [3 sites](taskSources.md#pendingchangestsx) · PendingEditPreview, PendingEdit, DescriptionVersion, ScopeChangeNotice, ScopeProposal, TaskFreshness, PendingChanges
- [ProjectPublication.tsx](../../../src/renderer/src/integrations/taskSources/ProjectPublication.tsx) · [4 sites](taskSources.md#projectpublicationtsx) · PublishedWorkItems, TaskSourceModal, PublicationModal, PublicationActions, ProjectPublication
- [PublicationControls.tsx](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx) · [12 sites](taskSources.md#publicationcontrolstsx) · PreviewText, PublishReview, LocalWorkItemSelection, PublicationDestination, PublishForm, LinkSummary, LinkReview, PublicationReconciliation, PublicationOutcomeCard, PublicationOutcomes, PublicationControls
- [TaskMetadata.tsx](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx) · [13 sites](taskSources.md#taskmetadatatsx) · MetadataField, StatusField, AssigneeField, PriorityField, DueDateField, IssueLabels, TaskMetadataFields
- [TaskSourceNotices.tsx](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx) · [8 sites](taskSources.md#tasksourcenoticestsx) · RoutingDecision, AssignmentDecision, TaskNotice, TaskSourceNotices
- [TaskSourceWorkItem.tsx](../../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx) · [7 sites](taskSources.md#tasksourceworkitemtsx) · taskControlActions, ContentChangedWarning, TaskContentControls, TaskSourceEditorView, TaskSourceWorkItem
- [UnlinkTask.tsx](../../../src/renderer/src/integrations/taskSources/UnlinkTask.tsx) · [5 sites](taskSources.md#unlinktasktsx) · UnlinkConfirmation, UnlinkTask
- [metadataDraft.ts](../../../src/renderer/src/integrations/taskSources/metadataDraft.ts) · taskMetadata, sameValues, changedMetadata, sameMetadata, metadataDraft
- [statusLabel.ts](../../../src/renderer/src/integrations/taskSources/statusLabel.ts) · statusLabel
- [taskContent.tsx](../../../src/renderer/src/integrations/taskSources/taskContent.tsx) · taskEditorContent, sameTaskContent
- [taskSourceContext.ts](../../../src/renderer/src/integrations/taskSources/taskSourceContext.ts) · useTaskSource
- [useTaskOptions.ts](../../../src/renderer/src/integrations/taskSources/useTaskOptions.ts) · useTaskOptions
- [useTaskSourceControls.ts](../../../src/renderer/src/integrations/taskSources/useTaskSourceControls.ts) · taskSourceAPI, useTaskSourceControls
- [useTaskSourceEditor.ts](../../../src/renderer/src/integrations/taskSources/useTaskSourceEditor.ts) · remoteDraft, pendingDraft, useTaskSourceEditor

## renderer/src/models

- [WorkItem.ts](../../../src/renderer/src/models/WorkItem.ts) · toWorkItem
- [kanban.ts](../../../src/renderer/src/models/kanban.ts) · canMoveWorkItemToColumn, getKanbanColumn, getColumnWorkItems, getKanbanItemOrder, getDropTarget, moveKanbanItem, moveKanbanItemOver
- [terminalLayout.ts](../../../src/renderer/src/models/terminalLayout.ts) · selectGroup, addPane, removePane, focusPane, cycleFrom
- [terminalOptions.ts](../../../src/renderer/src/models/terminalOptions.ts) · terminalOptions
- [workbenchDrag.ts](../../../src/renderer/src/models/workbenchDrag.ts) · startWorkbenchDrag, dropWorkbenchTab, readWorkbenchDrag
- [workbenchTabs.ts](../../../src/renderer/src/models/workbenchTabs.ts) · workbenchGroups, activeTabId, updateLayout, focusTab, pruneWorkbench, contentKey, unlockedGroup, openTab, activateNeighbour, closeTab, selectAdjacentTab, splitGroup, moveTab, layoutIds, restoreTabs, restoreWorkbench

## renderer/src/utils

- [convertHtmlToMarkdown.ts](../../../src/renderer/src/utils/convertHtmlToMarkdown.ts) · convertHtmlToMarkdown
- [formatMessageTimestamp.ts](../../../src/renderer/src/utils/formatMessageTimestamp.ts) · localDay, formatMessageTimestamp
- [hasText.ts](../../../src/renderer/src/utils/hasText.ts) · hasText
- [parseGitDiff.ts](../../../src/renderer/src/utils/parseGitDiff.ts) · markChangedRange, markChangedRanges, parseGitDiff
- [performanceTelemetry.ts](../../../src/renderer/src/utils/performanceTelemetry.ts) · [4 sites](shell.md#performancetelemetryts) · roundMs, recordMilestone, buildPayload, flushRendererPerformance, recordReactCommit, installRendererPerformanceTelemetry
- [platform.ts](../../../src/renderer/src/utils/platform.ts)
- [savedValues.ts](../../../src/renderer/src/utils/savedValues.ts)
- [snapshotStore.ts](../../../src/renderer/src/utils/snapshotStore.ts) · sameSnapshot, snapshotStore
- [splitStreamingMarkdown.ts](../../../src/renderer/src/utils/splitStreamingMarkdown.ts) · splitStreamingMarkdown
- [truncateDescription.ts](../../../src/renderer/src/utils/truncateDescription.ts) · truncateDescription
- [useOnScreen.ts](../../../src/renderer/src/utils/useOnScreen.ts) · useOnScreen
- [useSavedState.ts](../../../src/renderer/src/utils/useSavedState.ts) · saved, useSavedState
- [useStreamingText.ts](../../../src/renderer/src/utils/useStreamingText.ts) · [2 sites](shell.md#usestreamingtextts) · useStreamingText
- [useTrackedRequest.ts](../../../src/renderer/src/utils/useTrackedRequest.ts) · useTrackedRequest
- [useVisibleQuery.ts](../../../src/renderer/src/utils/useVisibleQuery.ts) · useVisibleQuery
- [watchQuery.ts](../../../src/renderer/src/utils/watchQuery.ts) · [2 sites](shell.md#watchqueryts) · watchQuery

## renderer/src/views

- [ConversationView.tsx](../../../src/renderer/src/views/ConversationView.tsx) · [5 sites](shell.md#conversationviewtsx) · useScrollToSource, ConversationTurns, useCheckedProviders, ConversationView
- [IdeaView.tsx](../../../src/renderer/src/views/IdeaView.tsx) · [20 sites](shell.md#ideaviewtsx) · useIdeaPanels, discussionName, DiscussionEntries, ResearchMenu, IdeaHeader, Discussion, IdeaEditor, useIdeaWorkspace, IdeaView
- [IdeasView.tsx](../../../src/renderer/src/views/IdeasView.tsx) · [8 sites](shell.md#ideasviewtsx) · IdeaEntry, IdeaList, ArchivedIdeas, IdeasView
- [KanbanView.tsx](../../../src/renderer/src/views/KanbanView.tsx) · [7 sites](shell.md#kanbanviewtsx) · ProjectDescription, ProjectHeader, KanbanActions, KanbanView
- [ProjectEditorView.tsx](../../../src/renderer/src/views/ProjectEditorView.tsx) · [10 sites](shell.md#projecteditorviewtsx) · ProjectEditorSection, ProjectIdentityFields, ProjectCommitInstructions, ProjectGeneralFields, ProjectAgentInstructions, ProjectEditorView
- [WorkItemView.tsx](../../../src/renderer/src/views/WorkItemView.tsx) · [11 sites](shell.md#workitemviewtsx) · usePlanningConversation, WorkItemDetailsFields, WorkItemActions, WorkItemProjectLink, WorkItemPlanningModal, WorkItemDetails, WorkItemView

## shared

- [actionReply.ts](../../../src/shared/actionReply.ts) · replyError, replySchemaFor
- [appApi.ts](../../../src/shared/appApi.ts)
- [appUpdates.ts](../../../src/shared/appUpdates.ts)
- [attachmentPolicy.ts](../../../src/shared/attachmentPolicy.ts) · getAttachmentPolicy, attachmentIssue, attachmentsIssue
- [conversations.ts](../../../src/shared/conversations.ts) · isConversationTurnActive, conversationTitleFromPrompt, summarizeConversation, conversationReplySchema
- [diagnostics.ts](../../../src/shared/diagnostics.ts)
- [editing.ts](../../../src/shared/editing.ts)
- [modelRecommendations.ts](../../../src/shared/modelRecommendations.ts) · target, recommendModels, missingTargets
- [modelTargets.ts](../../../src/shared/modelTargets.ts) · availableModelTargets
- [performance.ts](../../../src/shared/performance.ts)
- [projects.ts](../../../src/shared/projects.ts) · projectReplySchema
- [providers.ts](../../../src/shared/providers.ts) · hasProviderHome
- [repositoryCreation.ts](../../../src/shared/repositoryCreation.ts) · defaultRepositoryName
- [search.ts](../../../src/shared/search.ts) · matchSearch, searchSnippet, matchSearchContent
- [settings.ts](../../../src/shared/settings.ts)
- [skillMethods.ts](../../../src/shared/skillMethods.ts) · emptySkillMethod, requestedSkills, presetSteps
- [terminal.ts](../../../src/shared/terminal.ts) · terminalReplySchema
- [workbenchWindows.ts](../../../src/shared/workbenchWindows.ts)
- [workspaceTools.ts](../../../src/shared/workspaceTools.ts) · workspaceToolReplySchema

## shared/ideas

- [executionInput.ts](../../../src/shared/ideas/executionInput.ts) · serialize, executionInputExceedsLimit, executionInputContext
- [ideaDelivery.ts](../../../src/shared/ideas/ideaDelivery.ts) · breakdownIssues
- [ideaDiscussionSize.ts](../../../src/shared/ideas/ideaDiscussionSize.ts) · exceedsIdeaDiscussionLimit, ideaDiscussionBytes
- [ideaEvidence.ts](../../../src/shared/ideas/ideaEvidence.ts)
- [ideas.ts](../../../src/shared/ideas/ideas.ts) · ideaReplySchema
- [specificationChanges.ts](../../../src/shared/ideas/specificationChanges.ts) · specificationHasChanges
- [specificationImpact.ts](../../../src/shared/ideas/specificationImpact.ts) · specificationImpact

## shared/integrations/clickup

- [contracts.ts](../../../src/shared/integrations/clickup/contracts.ts) · clickUpReplySchema

## shared/integrations

- [contracts.ts](../../../src/shared/integrations/contracts.ts)

## shared/integrations/github

- [contracts.ts](../../../src/shared/integrations/github/contracts.ts) · githubReplySchema
- [issues.ts](../../../src/shared/integrations/github/issues.ts) · githubIssuesReplySchema, parseIssueReference
- [mergeReadiness.ts](../../../src/shared/integrations/github/mergeReadiness.ts) · mergeBlocker, autoMergeBlocker

## shared/integrations/taskSources

- [contracts.ts](../../../src/shared/integrations/taskSources/contracts.ts)
- [date.ts](../../../src/shared/integrations/taskSources/date.ts) · taskDate
- [externalTask.ts](../../../src/shared/integrations/taskSources/externalTask.ts) · mappedTaskStatus, taskPRReference
- [metadata.ts](../../../src/shared/integrations/taskSources/metadata.ts) · taskPriorityNumber
- [publication.ts](../../../src/shared/integrations/taskSources/publication.ts)

## shared/workItems

- [checks.ts](../../../src/shared/workItems/checks.ts)
- [difficultyEstimate.ts](../../../src/shared/workItems/difficultyEstimate.ts)
- [implementationPlan.ts](../../../src/shared/workItems/implementationPlan.ts)
- [planning.ts](../../../src/shared/workItems/planning.ts) · extractImplementationPlan, getAcceptedPlans, getPlanningProposal, getPlanningMessage, isPlanningEstimatePending, isPlanningTargetAvailable, canContinuePlanning, getCurrentAcceptedPlan
- [review.ts](../../../src/shared/workItems/review.ts) · getReviewChecks, reviewNeedsImplementationChanges, getReviewMessage
- [runs.ts](../../../src/shared/workItems/runs.ts)
- [workItemLifecycle.ts](../../../src/shared/workItems/workItemLifecycle.ts) · getWorkItemLifecycle
- [workItemTimeline.ts](../../../src/shared/workItems/workItemTimeline.ts) · createWorkItemTimelineEntry, getCurrentWorkItemTimeline, getCompletedWorkItemCommit, latestTimelineEntry
