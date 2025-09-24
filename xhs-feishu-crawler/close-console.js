// 复制这段代码到控制台运行
const modal = document.getElementById('noteContainer');
if (modal && modal.offsetParent !== null) {
    console.log('找到弹窗');
    const btn = modal.querySelector('.close-circle .close') || modal.querySelector('.close');
    if (btn) {
        console.log('找到关闭按钮，点击');
        btn.click();
        setTimeout(() => console.log('关闭结果:', modal.offsetParent === null), 500);
    } else {
        console.log('没找到关闭按钮');
    }
} else {
    console.log('没有打开的弹窗');
}