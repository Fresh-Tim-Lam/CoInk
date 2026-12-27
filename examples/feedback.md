### 批改 · 检查时移方向

先写成 $y(t)=3x(-2(t-3))$。时移为 $3$，反转来自负的缩放因子。

\[
\begin{aligned}
Y(j\omega)&=\frac32 e^{-j3\omega} X(-j\omega/2)\\
&=\frac{3e^{-j3\omega}}{4-j\omega}
\end{aligned}
\]

所以幅度谱为 $\frac{3}{\sqrt{16+\omega^2}}$，相位谱为 $-3\omega+\arctan(\omega/4)$（模 $2\pi$）。

试着解释为什么分母里是负号。
