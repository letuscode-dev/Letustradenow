import { isMultiplierContract } from '@/components/shared';
import cloneThorough from '@/utils/clone';
import JSInterpreter from '@deriv/js-interpreter';
import { unrecoverable_errors } from '../../../constants/messages';
import { observer as globalObserver } from '../../../utils/observer';
import { api_base } from '../../api/api-base';
import Interface from '../Interface';
import { createScope } from './cliTools';

JSInterpreter.prototype.takeStateSnapshot = function () {
    const newStateStack = cloneThorough(this.stateStack, undefined, undefined, undefined, true);
    return newStateStack;
};

JSInterpreter.prototype.restoreStateSnapshot = function (snapshot) {
    this.stateStack = cloneThorough(snapshot, undefined, undefined, undefined, true);
    this.global = this.stateStack[0].scope.object || this.stateStack[0].scope;
    this.initFunc_(this, this.global);
};

const botInitialized = bot => bot && bot.tradeEngine.options;
const botStarted = bot => botInitialized(bot) && bot.tradeEngine.tradeOptions;
const shouldRestartOnError = (bot, errorName = '') =>
    !unrecoverable_errors.includes(errorName) && botInitialized(bot) && bot.tradeEngine.options.shouldRestartOnError;

const shouldStopOnError = (bot, errorName = '') => {
    const stopErrors = ['SellNotAvailableCustom', 'ContractCreationFailure', 'InvalidtoBuy'];
    if (stopErrors.includes(errorName) && botInitialized(bot)) {
        return true;
    }
    return false;
};

const timeMachineEnabled = bot => botInitialized(bot) && bot.tradeEngine.options.timeMachineEnabled;

// TODO chek beforState & duringState & startState
const Interpreter = () => {
    let $scope = createScope();
    let bot = Interface($scope);
    let interpreter = {};
    let onFinish;

    $scope.observer.register('REVERT', watchName =>
        revert(watchName === 'before' ? $scope.beforeState : $scope.duringState)
    );

    function init() {
        $scope = createScope();
        bot = Interface($scope);
        interpreter = {};
        onFinish = () => {};
    }

    function revert(state) {
        interpreter.restoreStateSnapshot(state);
        interpreter.paused_ = false;
        loop();
    }

    function loop() {
        if ($scope.stopped || !interpreter.run()) {
            onFinish(interpreter.pseudoToNative(interpreter.value));
        }
    }

    function createAsync(js_interpreter, func) {
        const asyncFunc = (...args) => {
            const callback = args.pop();

            // Workaround for unknown number of args
            const reversed_args = args.slice().reverse();
            const first_defined_arg_idx = reversed_args.findIndex(arg => arg !== undefined);

            // Remove extra undefined args from end of the args
            const function_args = first_defined_arg_idx < 0 ? [] : reversed_args.slice(first_defined_arg_idx).reverse();
            // End of workaround

            func(...function_args.map(arg => js_interpreter.pseudoToNative(arg)))
                .then(rv => {
                    callback(js_interpreter.nativeToPseudo(rv));
                    loop();
                })
                .catch(e => {
                    // e.error for errors get from API, e for code errors
                    $scope.observer.emit('Error', e.error || e);
                });
        };

        // TODO: This is a workaround, create issue on original repo, once fixed
        // remove this. We don't know how many args are going to be passed, so we
        // assume a max of 100.
        const MAX_ACCEPTABLE_FUNC_ARGS = 100;
        Object.defineProperty(asyncFunc, 'length', { value: MAX_ACCEPTABLE_FUNC_ARGS + 1 });
        return js_interpreter.createAsyncFunction(asyncFunc);
    }

    function initFunc(js_interpreter, scope) {
        const bot_interface = bot.getInterface();
        const { getTicksInterface, alert, prompt, sleep, console: custom_console } = bot_interface;
        const ticks_interface = getTicksInterface;

        js_interpreter.setProperty(scope, 'console', js_interpreter.nativeToPseudo(custom_console));
        js_interpreter.setProperty(scope, 'alert', js_interpreter.nativeToPseudo(alert));
        js_interpreter.setProperty(scope, 'prompt', js_interpreter.nativeToPseudo(prompt));
        js_interpreter.setProperty(
            scope,
            'getPurchaseReference',
            js_interpreter.nativeToPseudo(bot_interface.getPurchaseReference)
        );

        const pseudo_bot_interface = js_interpreter.nativeToPseudo(bot_interface);

        Object.entries(ticks_interface).forEach(([name, f]) =>
            js_interpreter.setProperty(pseudo_bot_interface, name, createAsync(js_interpreter, f))
        );

        js_interpreter.setProperty(
            pseudo_bot_interface,
            'start',
            js_interpreter.nativeToPseudo((...args) => {
                const { start } = bot_interface;
                if (shouldRestartOnError(bot)) {
                    $scope.startState = js_interpreter.takeStateSnapshot();
                }
                start(...args);
            })
        );

        js_interpreter.setProperty(
            pseudo_bot_interface,
            'purchase',
            createAsync(js_interpreter, bot_interface.purchase)
        );
        js_interpreter.setProperty(
            pseudo_bot_interface,
            'purchaseMatchingOverUnder',
            createAsync(js_interpreter, bot_interface.purchaseMatchingOverUnder)
        );
        js_interpreter.setProperty(
            pseudo_bot_interface,
            'startMatchingOverUnderScan',
            createAsync(js_interpreter, bot_interface.startMatchingOverUnderScan)
        );
        js_interpreter.setProperty(pseudo_bot_interface, 'runThirdTickAnchorDiffers', createAsync(js_interpreter, bot_interface.runThirdTickAnchorDiffers));
        js_interpreter.setProperty(pseudo_bot_interface, 'runAnchorTransitionMatrix', createAsync(js_interpreter, bot_interface.runAnchorTransitionMatrix));
        js_interpreter.setProperty(pseudo_bot_interface, 'runAnchorTransitionMatrixLeast', createAsync(js_interpreter, bot_interface.runAnchorTransitionMatrixLeast));
        js_interpreter.setProperty(pseudo_bot_interface, 'runAnchorTransitionMatrixOver2', createAsync(js_interpreter, bot_interface.runAnchorTransitionMatrixOver2));
        js_interpreter.setProperty(pseudo_bot_interface, 'runFrequencyGroupDiffers', createAsync(js_interpreter, bot_interface.runFrequencyGroupDiffers));
        js_interpreter.setProperty(pseudo_bot_interface, 'runSuddenSurgeDiffers', createAsync(js_interpreter, bot_interface.runSuddenSurgeDiffers));
        js_interpreter.setProperty(pseudo_bot_interface, 'runDigitFrequencyRiseOver', createAsync(js_interpreter, bot_interface.runDigitFrequencyRiseOver));
        js_interpreter.setProperty(pseudo_bot_interface, 'runTickExhaustionReset', createAsync(js_interpreter, bot_interface.runTickExhaustionReset));
        js_interpreter.setProperty(pseudo_bot_interface, 'runAdaptiveResetProbability', createAsync(js_interpreter, bot_interface.runAdaptiveResetProbability));
        js_interpreter.setProperty(pseudo_bot_interface, 'runDominantDigitMomentum', createAsync(js_interpreter, bot_interface.runDominantDigitMomentum));
        js_interpreter.setProperty(pseudo_bot_interface, 'runDualDigitMomentum', createAsync(js_interpreter, bot_interface.runDualDigitMomentum));
        js_interpreter.setProperty(pseudo_bot_interface, 'runUnchangedPercentageDiffers', createAsync(js_interpreter, bot_interface.runUnchangedPercentageDiffers));
        js_interpreter.setProperty(pseudo_bot_interface, 'runAdaptiveConditionalDigitAvoidance', createAsync(js_interpreter, bot_interface.runAdaptiveConditionalDigitAvoidance));
        js_interpreter.setProperty(pseudo_bot_interface, 'runSixContractLoop', createAsync(js_interpreter, bot_interface.runSixContractLoop));
        js_interpreter.setProperty(pseudo_bot_interface, 'runThreeReferenceOver', createAsync(js_interpreter, bot_interface.runThreeReferenceOver));
        js_interpreter.setProperty(pseudo_bot_interface, 'runVirtualLossOver', createAsync(js_interpreter, bot_interface.runVirtualLossOver));
        js_interpreter.setProperty(pseudo_bot_interface, 'runLastTwoHighUnderEight', createAsync(js_interpreter, bot_interface.runLastTwoHighUnderEight));
        js_interpreter.setProperty(
            pseudo_bot_interface,
            'purchaseOverrideContractType',
            createAsync(js_interpreter, bot_interface.purchaseOverrideContractType)
        );
        js_interpreter.setProperty(
            pseudo_bot_interface,
            'configureRiseFallHedgeEntry',
            createAsync(js_interpreter, bot_interface.configureRiseFallHedgeEntry)
        );
        [
            'analyzeLastTickDigit',
            'purchaseLastTickDigitDiffer',
            'lastTickDigitResult',
            'analyzeFirstDecimalDigit',
            'purchaseFirstDecimalDigitDiffer',
            'firstDecimalDigitResult',
        ].forEach(name =>
            js_interpreter.setProperty(pseudo_bot_interface, name, createAsync(js_interpreter, bot_interface[name]))
        );
        js_interpreter.setProperty(
            pseudo_bot_interface,
            'readyRiseFallHedge',
            createAsync(js_interpreter, bot_interface.readyRiseFallHedge)
        );
        js_interpreter.setProperty(
            pseudo_bot_interface,
            'purchaseRiseFallHedge',
            createAsync(js_interpreter, bot_interface.purchaseRiseFallHedge)
        );
        js_interpreter.setProperty(
            pseudo_bot_interface,
            'settleRiseFallHedge',
            createAsync(js_interpreter, bot_interface.settleRiseFallHedge)
        );
        js_interpreter.setProperty(
            pseudo_bot_interface,
            'sellAtMarket',
            createAsync(js_interpreter, bot_interface.sellAtMarket)
        );
        // Percentage Filter needs an awaited Deriv ticks_history request when the
        // live cache is still short — register as async like purchase/getTicks.
        if (typeof bot_interface.evaluatePercentageFilter === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluatePercentageFilter',
                createAsync(js_interpreter, bot_interface.evaluatePercentageFilter)
            );
        }
        // Digit % is intentionally sync — bots call Over/Under many times per tick.
        // Keep the nativeToPseudo binding from bot_interface (do not wrap in createAsync).
        // Last-two odd check is sync for the same reason: wrapping it would wait a turn
        // and the next Deriv tick could arrive before the digits were read.
        if (typeof bot_interface.lastDigitsAllOdd === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'lastDigitsAllOdd',
                js_interpreter.nativeToPseudo(bot_interface.lastDigitsAllOdd)
            );
        }
        if (typeof bot_interface.evaluateColdDigit === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateColdDigit',
                createAsync(js_interpreter, bot_interface.evaluateColdDigit)
            );
        }
        if (typeof bot_interface.evaluateConsecutiveDigitsOver === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateConsecutiveDigitsOver',
                createAsync(js_interpreter, bot_interface.evaluateConsecutiveDigitsOver)
            );
        }
        if (typeof bot_interface.evaluateWindowIndexDiffers === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateWindowIndexDiffers',
                createAsync(js_interpreter, bot_interface.evaluateWindowIndexDiffers)
            );
        }
        if (typeof bot_interface.evaluateRepeatReappearDiffers === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateRepeatReappearDiffers',
                createAsync(js_interpreter, bot_interface.evaluateRepeatReappearDiffers)
            );
        }
        if (typeof bot_interface.evaluateStrategyVoting === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateStrategyVoting',
                createAsync(js_interpreter, bot_interface.evaluateStrategyVoting)
            );
        }
        if (typeof bot_interface.evaluateSequentialDigitDiffersScan === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateSequentialDigitDiffersScan',
                createAsync(js_interpreter, bot_interface.evaluateSequentialDigitDiffersScan)
            );
        }
        if (typeof bot_interface.evaluateOddEvenHotDigitScan === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateOddEvenHotDigitScan',
                createAsync(js_interpreter, bot_interface.evaluateOddEvenHotDigitScan)
            );
        }
        if (typeof bot_interface.evaluateParityRunDiffersScan === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateParityRunDiffersScan',
                createAsync(js_interpreter, bot_interface.evaluateParityRunDiffersScan)
            );
        }
        if (typeof bot_interface.evaluatePatternSwitch === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluatePatternSwitch',
                createAsync(js_interpreter, bot_interface.evaluatePatternSwitch)
            );
        }
        if (typeof bot_interface.evaluateDoubleDigitReturnDiffers === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateDoubleDigitReturnDiffers',
                createAsync(js_interpreter, bot_interface.evaluateDoubleDigitReturnDiffers)
            );
        }
        if (typeof bot_interface.evaluateDigitPairReturnDiffers === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateDigitPairReturnDiffers',
                createAsync(js_interpreter, bot_interface.evaluateDigitPairReturnDiffers)
            );
        }
        if (typeof bot_interface.evaluateRecurringPatternDiffer === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateRecurringPatternDiffer',
                createAsync(js_interpreter, bot_interface.evaluateRecurringPatternDiffer)
            );
        }
        if (typeof bot_interface.replayRecurringPatternDiffer === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayRecurringPatternDiffer',
                createAsync(js_interpreter, bot_interface.replayRecurringPatternDiffer)
            );
        }
        if (typeof bot_interface.evaluateRecurringPatternOver2 === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateRecurringPatternOver2',
                createAsync(js_interpreter, bot_interface.evaluateRecurringPatternOver2)
            );
        }
        if (typeof bot_interface.replayRecurringPatternOver2 === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayRecurringPatternOver2',
                createAsync(js_interpreter, bot_interface.replayRecurringPatternOver2)
            );
        }
        if (typeof bot_interface.evaluateRecurringPatternUnder7 === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateRecurringPatternUnder7',
                createAsync(js_interpreter, bot_interface.evaluateRecurringPatternUnder7)
            );
        }
        if (typeof bot_interface.replayRecurringPatternUnder7 === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayRecurringPatternUnder7',
                createAsync(js_interpreter, bot_interface.replayRecurringPatternUnder7)
            );
        }
        if (typeof bot_interface.evaluateRepeatedDigitRecurrence === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateRepeatedDigitRecurrence',
                createAsync(js_interpreter, bot_interface.evaluateRepeatedDigitRecurrence)
            );
        }
        if (typeof bot_interface.replayRepeatedDigitRecurrence === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayRepeatedDigitRecurrence',
                createAsync(js_interpreter, bot_interface.replayRepeatedDigitRecurrence)
            );
        }
        if (typeof bot_interface.evaluateMissingDigitReturn === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateMissingDigitReturn',
                createAsync(js_interpreter, bot_interface.evaluateMissingDigitReturn)
            );
        }
        if (typeof bot_interface.replayMissingDigitReturn === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayMissingDigitReturn',
                createAsync(js_interpreter, bot_interface.replayMissingDigitReturn)
            );
        }
        if (typeof bot_interface.evaluateTopTwoDigitGap === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateTopTwoDigitGap',
                createAsync(js_interpreter, bot_interface.evaluateTopTwoDigitGap)
            );
        }
        if (typeof bot_interface.replayTopTwoDigitGap === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayTopTwoDigitGap',
                createAsync(js_interpreter, bot_interface.replayTopTwoDigitGap)
            );
        }
        if (typeof bot_interface.evaluateTieDigitDiffer === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateTieDigitDiffer',
                createAsync(js_interpreter, bot_interface.evaluateTieDigitDiffer)
            );
        }
        if (typeof bot_interface.evaluateRankDropDiffer === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateRankDropDiffer',
                createAsync(js_interpreter, bot_interface.evaluateRankDropDiffer)
            );
        }
        if (typeof bot_interface.replayRankDropDiffer === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayRankDropDiffer',
                createAsync(js_interpreter, bot_interface.replayRankDropDiffer)
            );
        }
        if (typeof bot_interface.replayTieDigitDiffer === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayTieDigitDiffer',
                createAsync(js_interpreter, bot_interface.replayTieDigitDiffer)
            );
        }
        if (typeof bot_interface.evaluateAscendingRankNext === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateAscendingRankNext',
                createAsync(js_interpreter, bot_interface.evaluateAscendingRankNext)
            );
        }
        if (typeof bot_interface.replayAscendingRankNext === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayAscendingRankNext',
                createAsync(js_interpreter, bot_interface.replayAscendingRankNext)
            );
        }
        if (typeof bot_interface.evaluateZeroOneRise === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateZeroOneRise',
                createAsync(js_interpreter, bot_interface.evaluateZeroOneRise)
            );
        }
        if (typeof bot_interface.replayZeroOneRise === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayZeroOneRise',
                createAsync(js_interpreter, bot_interface.replayZeroOneRise)
            );
        }
        if (typeof bot_interface.evaluateDigitRiseDiffer === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateDigitRiseDiffer',
                createAsync(js_interpreter, bot_interface.evaluateDigitRiseDiffer)
            );
        }
        if (typeof bot_interface.replayDigitRiseDiffer === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayDigitRiseDiffer',
                createAsync(js_interpreter, bot_interface.replayDigitRiseDiffer)
            );
        }
        if (typeof bot_interface.evaluateLowHighFlipOver === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateLowHighFlipOver',
                createAsync(js_interpreter, bot_interface.evaluateLowHighFlipOver)
            );
        }
        if (typeof bot_interface.replayLowHighFlipOver === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'replayLowHighFlipOver',
                createAsync(js_interpreter, bot_interface.replayLowHighFlipOver)
            );
        }
        if (typeof bot_interface.evaluateTripleDigitMartingaleScan === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateTripleDigitMartingaleScan',
                createAsync(js_interpreter, bot_interface.evaluateTripleDigitMartingaleScan)
            );
        }
        if (typeof bot_interface.evaluateDigitPercentageDecrease === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'evaluateDigitPercentageDecrease',
                createAsync(js_interpreter, bot_interface.evaluateDigitPercentageDecrease)
            );
        }
        if (typeof bot_interface.switchTradeSymbol === 'function') {
            js_interpreter.setProperty(
                pseudo_bot_interface,
                'switchTradeSymbol',
                createAsync(js_interpreter, bot_interface.switchTradeSymbol)
            );
        }
        js_interpreter.setProperty(scope, 'Bot', pseudo_bot_interface);
        js_interpreter.setProperty(
            scope,
            'watch',
            createAsync(js_interpreter, watchName => {
                const { watch } = bot.getInterface();

                if (timeMachineEnabled(bot)) {
                    const snapshot = interpreter.takeStateSnapshot();
                    if (watchName === 'before') {
                        $scope.beforeState = snapshot;
                    } else {
                        $scope.duringState = snapshot;
                    }
                }

                return watch(watchName);
            })
        );

        js_interpreter.setProperty(scope, 'sleep', createAsync(js_interpreter, sleep));
    }

    async function stop() {
        return new Promise((resolve, reject) => {
            try {
                const global_timeouts = globalObserver.getState('global_timeouts') ?? [];
                const is_timeouts_cancellable = Object.keys(global_timeouts).every(
                    timeout => global_timeouts[timeout].is_cancellable
                );

                if (!bot.tradeEngine.contractId && is_timeouts_cancellable) {
                    api_base.is_stopping = true;
                    // When user is rate limited, allow them to stop the bot immediately
                    // granted there is no active contract.
                    global_timeouts.forEach(timeout => clearTimeout(global_timeouts[timeout]));
                    terminateSession().then(() => {
                        api_base.is_stopping = false;
                        resolve();
                    });
                } else if (
                    bot.tradeEngine.isSold === false &&
                    !$scope.is_error_triggered &&
                    isMultiplierContract(bot?.tradeEngine?.data?.contract?.contract_type ?? '')
                ) {
                    globalObserver.register('contract.status', async contractStatus => {
                        if (contractStatus.id === 'contract.sold') {
                            terminateSession().then(() => resolve());
                        }
                    });
                } else {
                    api_base.is_stopping = true;
                    terminateSession().then(() => {
                        api_base.is_stopping = false;
                        resolve();
                    });
                }
            } catch (e) {
                reject(e);
            }
        });
    }

    async function terminateSession() {
        return new Promise((resolve, reject) => {
            try {
                $scope.stopped = true;
                $scope.is_error_triggered = false;
                bot.tradeEngine.stopMatchingOverUnderScan?.();
                globalObserver.emit('bot.stop');
                const { ticksService } = $scope;
                // Unsubscribe previous ticks_history subscription
                // Unsubscribe the subscriptions from Proposal, Balance and OpenContract
                api_base.clearSubscriptions();

                ticksService.unsubscribeFromTicksService().then(() => {
                    resolve();
                });
            } catch (error) {
                reject(error);
            }
        });
    }

    async function unsubscribeFromTicksService() {
        const { ticksService } = $scope;
        return new Promise((resolve, reject) => {
            try {
                ticksService.unsubscribeFromTicksService().then(() => {
                    resolve();
                });
            } catch (e) {
                reject(e);
            }
        });
    }

    function run(code) {
        return new Promise((resolve, reject) => {
            const onError = e => {
                if ($scope.stopped) {
                    return;
                }
                // DBot handles 'InvalidToken' internally
                if (e.code === 'InvalidToken') {
                    globalObserver.emit('client.invalid_token');
                    return;
                }
                if (shouldStopOnError(bot, e?.code)) {
                    globalObserver.emit('ui.log.error', e.message);
                    globalObserver.emit('bot.click_stop');
                    return;
                }

                $scope.is_error_triggered = true;
                if (!shouldRestartOnError(bot, e.code) || !botStarted(bot)) {
                    reject(e);
                    return;
                }

                globalObserver.emit('Error', e);
                const { initArgs, tradeOptions } = bot.tradeEngine;
                terminateSession();
                init();
                $scope.observer.register('Error', onError);
                bot.tradeEngine.init(...initArgs);
                bot.tradeEngine.start(tradeOptions);
                const canRestoreState = $scope.startState && interpreter?.restoreStateSnapshot instanceof Function;
                if (canRestoreState) {
                    revert($scope.startState);
                }
            };

            $scope.observer.register('Error', onError);

            interpreter = new JSInterpreter(code, initFunc);
            onFinish = resolve;

            loop();
        });
    }

    return { stop, run, terminateSession, bot, unsubscribeFromTicksService };
};
export default Interpreter;

export const createInterpreter = () => new Interpreter();
