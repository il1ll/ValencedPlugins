package com.coder.textanimation.engine;

import android.graphics.Color;
import android.text.TextPaint;
import android.text.style.CharacterStyle;
import android.text.style.UpdateAppearance;

public final class HideSpan extends CharacterStyle implements UpdateAppearance {
    public final AnimatedSpan owner;

    HideSpan(AnimatedSpan owner) {
        this.owner = owner;
    }

    @Override
    public void updateDrawState(TextPaint paint) {
        paint.setColor(Color.TRANSPARENT);
        paint.clearShadowLayer();
    }
}
