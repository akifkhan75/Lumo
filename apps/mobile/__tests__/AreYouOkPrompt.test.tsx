import React from 'react';
import { Vibration } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import AreYouOkPrompt, { ASK_SECONDS } from '../components/AreYouOkPrompt';

describe('AreYouOkPrompt', () => {
  beforeEach(() => { jest.clearAllMocks(); jest.useFakeTimers(); jest.spyOn(Vibration, 'vibrate').mockImplementation(() => undefined); jest.spyOn(Vibration, 'cancel').mockImplementation(() => undefined); });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  const mount = (p: Partial<React.ComponentProps<typeof AreYouOkPrompt>> = {}) => {
    const fns = { onOk: jest.fn(), onHelp: jest.fn(), onTimeout: jest.fn() };
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<AreYouOkPrompt visible {...fns} {...p} />); });
    return { t, ...fns };
  };
  const press = (t: renderer.ReactTestRenderer, label: RegExp) => act(() => t.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && label.test(n.props.accessibilityLabel) && n.props.onPress)[0].props.onPress());

  it('is a question: it vibrates, says nothing has been sent, and has two large labelled answers', () => {
    const { t } = mount();
    expect(Vibration.vibrate).toHaveBeenCalled();
    const text = JSON.stringify(t.toJSON());
    expect(text).toContain('Are you OK?');
    expect(text).toMatch(/countdown starts to alert your contacts/);
    expect(text).not.toMatch(/notified|sent|alerted your contacts\./i);
    const labels = new Set(t.root.findAll(n => n.props.accessibilityRole === 'button' && n.props.onPress).map(n => n.props.accessibilityLabel));
    expect([...labels]).toHaveLength(2);
  });

  it('"I\'m OK" closes it and never opens the countdown, even after the time would have run out', () => {
    const { t, onOk, onHelp, onTimeout } = mount();
    press(t, /I am OK/);
    expect(onOk).toHaveBeenCalledTimes(1);
    expect(onHelp).not.toHaveBeenCalled();
    act(() => { t.update(<AreYouOkPrompt visible={false} onOk={onOk} onHelp={onHelp} onTimeout={onTimeout} />); });
    act(() => { jest.advanceTimersByTime((ASK_SECONDS + 5) * 1000); });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('"I need help" asks for the countdown now', () => {
    const { t, onHelp, onTimeout } = mount();
    press(t, /I need help/);
    expect(onHelp).toHaveBeenCalledTimes(1);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('NO ANSWER opens the countdown exactly once when the time runs out, and not a second early', () => {
    const { onTimeout } = mount();
    act(() => { jest.advanceTimersByTime((ASK_SECONDS - 1) * 1000); });
    expect(onTimeout).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(1000); });
    expect(onTimeout).toHaveBeenCalledTimes(1);
    act(() => { jest.advanceTimersByTime(30_000); });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('counts down on screen, and announces the time to a screen reader in steps of 5 seconds', () => {
    const { t } = mount();
    const body = () => t.root.findAll(n => n.props.accessibilityLiveRegion === 'polite')[0].props.children as string;
    expect(body()).toContain(`in about ${ASK_SECONDS} seconds`);
    act(() => { jest.advanceTimersByTime(2000); });
    expect(JSON.stringify(t.toJSON())).toContain(`${ASK_SECONDS - 2}`);
    expect(body()).toContain('in about 15 seconds');
    act(() => { jest.advanceTimersByTime(3000); });
    expect(body()).toContain('in about 10 seconds');
  });

  it('does nothing while hidden, and closing it stops the clock', () => {
    (Vibration.vibrate as jest.Mock).mockClear();
    const { t, onTimeout } = mount({ visible: false });
    act(() => { jest.advanceTimersByTime(60_000); });
    expect(onTimeout).not.toHaveBeenCalled();
    expect(Vibration.vibrate).not.toHaveBeenCalled();
    act(() => { t.unmount(); });
  });
});

describe('AreYouOkPrompt wording', () => {
  it('says what was heard when it was voice, and what was noticed when it was motion', () => {
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<AreYouOkPrompt visible heard="voice" onOk={jest.fn()} onHelp={jest.fn()} onTimeout={jest.fn()} />); });
    expect(JSON.stringify(t.toJSON())).toMatch(/We heard something that may be a call for help/);
    act(() => { t.update(<AreYouOkPrompt visible onOk={jest.fn()} onHelp={jest.fn()} onTimeout={jest.fn()} />); });
    expect(JSON.stringify(t.toJSON())).toMatch(/We noticed a hard impact or fall/);
    act(() => { t.unmount(); });
  });
});
